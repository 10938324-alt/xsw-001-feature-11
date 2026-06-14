import { computed, ref, watch } from 'vue'
import { seedItems, seedReviews, seedVillagers } from '../data/seedData'
import { loadState, saveState } from '../services/storage'

const DAILY_PUBLISH_LIMIT = 3
const PAGE_LOAD_PERF_TIME = typeof performance !== 'undefined' ? performance.now() : 0

const initialState = loadState({
  items: seedItems,
  villagers: seedVillagers,
  reviews: seedReviews,
  publishLogs: [],
  timeSecurity: {
    lastSysTime: 0,
    lastPerfTimeAtSave: 0,
    clockSkewDetected: false,
    totalPublishCount: 0
  }
})

function getTodayDateStr() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getPerfTime() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

export function useMarketplace() {
  const items = ref(initialState.items)
  const villagers = ref(initialState.villagers)
  const reviews = ref(initialState.reviews)
  const publishLogs = ref(initialState.publishLogs || [])
  const timeSecurity = ref(initialState.timeSecurity || {
    lastSysTime: 0,
    lastPerfTimeAtSave: 0,
    clockSkewDetected: false,
    totalPublishCount: 0
  })

  function checkTimeSecurity() {
    const nowSys = Date.now()
    const nowPerf = getPerfTime()
    const lastSys = timeSecurity.value.lastSysTime
    const lastPerfAtSave = timeSecurity.value.lastPerfTimeAtSave

    if (lastSys > 0) {
      const sysDiff = nowSys - lastSys
      const perfDiff = nowPerf - lastPerfAtSave
      const skewThreshold = 60000

      if (sysDiff < -skewThreshold) {
        timeSecurity.value.clockSkewDetected = true
      } else if (Math.abs(sysDiff - perfDiff) > skewThreshold * 2) {
        timeSecurity.value.clockSkewDetected = true
      }
    }

    timeSecurity.value.lastSysTime = nowSys
    timeSecurity.value.lastPerfTimeAtSave = nowPerf

    return !timeSecurity.value.clockSkewDetected
  }

  function getEffectiveDailyCount(villagerId) {
    const today = getTodayDateStr()
    const fromItems = items.value.filter(
      (item) => item.ownerId === villagerId && item.createdAt === today
    ).length
    const fromLogs = publishLogs.value.filter(
      (log) => log.villagerId === villagerId && log.date === today
    ).length
    const baseCount = Math.max(fromItems, fromLogs)

    if (timeSecurity.value.clockSkewDetected) {
      const estimatedDayCount = Math.ceil(timeSecurity.value.totalPublishCount / 7)
      return Math.max(baseCount, Math.min(estimatedDayCount, DAILY_PUBLISH_LIMIT))
    }

    return baseCount
  }

  watch(
    [items, villagers, reviews, publishLogs, timeSecurity],
    () => {
      checkTimeSecurity()
      saveState({
        items: items.value,
        villagers: villagers.value,
        reviews: reviews.value,
        publishLogs: publishLogs.value,
        timeSecurity: timeSecurity.value
      })
    },
    { deep: true }
  )

  const completedItems = computed(() => items.value.filter((item) => item.status === '已换出'))

  const marketStats = computed(() => ({
    listed: items.value.length,
    available: items.value.filter((item) => item.status === '可交换').length,
    completed: completedItems.value.length,
    reviewCount: reviews.value.length
  }))

  const leaderboard = computed(() => {
    return villagers.value
      .map((villager) => {
        const receivedReviews = reviews.value.filter((review) => review.toVillagerId === villager.id)
        const averageRating = average(receivedReviews.map((review) => review.rating))
        const goodRate =
          receivedReviews.length === 0
            ? 0
            : receivedReviews.filter((review) => review.rating >= 4).length / receivedReviews.length
        const score = villager.successCount * 10 + goodRate * 20 + averageRating * 4

        return {
          ...villager,
          averageRating,
          goodRate,
          score
        }
      })
      .sort((a, b) => b.score - a.score)
  })

  function getDailyPublishCount(villagerId) {
    return getEffectiveDailyCount(villagerId)
  }

  function getRemainingPublishCount(villagerId) {
    const used = getDailyPublishCount(villagerId)
    return Math.max(0, DAILY_PUBLISH_LIMIT - used)
  }

  function canPublishToday(villagerId) {
    return getRemainingPublishCount(villagerId) > 0
  }

  function isTimeSkewed() {
    return timeSecurity.value.clockSkewDetected
  }

  function getNextResetTime() {
    const now = new Date()
    const tomorrow = new Date(now)
    tomorrow.setDate(tomorrow.getDate() + 1)
    tomorrow.setHours(0, 0, 0, 0)
    const diffMs = tomorrow - now
    const hours = Math.floor(diffMs / (1000 * 60 * 60))
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60))
    return { hours, minutes, totalMs: diffMs }
  }

  function addItem(payload) {
    checkTimeSecurity()

    const today = getTodayDateStr()
    const owner = villagers.value.find((villager) => villager.id === payload.ownerId)

    if (!canPublishToday(payload.ownerId)) {
      const resetTime = getNextResetTime()
      let message = `今日发布已达上限（${DAILY_PUBLISH_LIMIT}条），请明日再来。\n距离明天零点将重置发布次数，还有约 ${resetTime.hours}小时${resetTime.minutes}分钟。`

      if (timeSecurity.value.clockSkewDetected) {
        message = `发布失败：检测到系统时间可能被调整，为公平起见暂无法发布。\n请将设备时间恢复正常后重试。`
      }

      const error = new Error(message)
      error.code = 'DAILY_LIMIT_EXCEEDED'
      error.resetTime = resetTime
      error.timeSkewed = timeSecurity.value.clockSkewDetected
      throw error
    }

    const nowSys = Date.now()
    const nowPerf = getPerfTime()

    const created = {
      ...payload,
      id: `item-${crypto.randomUUID()}`,
      village: owner?.village ?? payload.village,
      status: '可交换',
      createdAt: today
    }

    items.value = [created, ...items.value]

    publishLogs.value = [
      {
        villagerId: payload.ownerId,
        date: today,
        itemId: created.id,
        timestamp: nowSys,
        perfTime: nowPerf
      },
      ...publishLogs.value
    ]

    timeSecurity.value.lastSysTime = nowSys
    timeSecurity.value.lastPerfTimeAtSave = nowPerf
    timeSecurity.value.totalPublishCount = (timeSecurity.value.totalPublishCount || 0) + 1

    return created
  }

  function updateItemStatus(itemId, status) {
    items.value = items.value.map((item) => {
      if (item.id !== itemId) return item

      if (item.status !== '已换出' && status === '已换出') {
        incrementSuccess(item.ownerId)
      }

      return { ...item, status }
    })
  }

  function addReview(payload) {
    const item = items.value.find((candidate) => candidate.id === payload.itemId)
    if (!item) return

    reviews.value = [
      {
        ...payload,
        id: `review-${crypto.randomUUID()}`,
        toVillagerId: item.ownerId,
        createdAt: new Date().toISOString().slice(0, 10)
      },
      ...reviews.value
    ]
  }

  function getOwner(ownerId) {
    return villagers.value.find((villager) => villager.id === ownerId)
  }

  function getItemAverageRating(itemId) {
    return average(reviews.value.filter((review) => review.itemId === itemId).map((review) => review.rating))
  }

  function incrementSuccess(villagerId) {
    villagers.value = villagers.value.map((villager) => {
      if (villager.id !== villagerId) return villager
      return { ...villager, successCount: villager.successCount + 1 }
    })
  }

  return {
    items,
    villagers,
    reviews,
    addItem,
    addReview,
    updateItemStatus,
    getOwner,
    getItemAverageRating,
    leaderboard,
    marketStats,
    getDailyPublishCount,
    getRemainingPublishCount,
    canPublishToday,
    getNextResetTime,
    isTimeSkewed,
    DAILY_PUBLISH_LIMIT
  }
}

function average(values) {
  if (!values.length) return 0
  return Number((values.reduce((total, value) => total + value, 0) / values.length).toFixed(1))
}
