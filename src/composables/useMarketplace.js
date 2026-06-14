import { computed, ref, watch } from 'vue'
import { seedItems, seedReviews, seedVillagers } from '../data/seedData'
import { loadState, saveState } from '../services/storage'

const DAILY_PUBLISH_LIMIT = 3

const initialState = loadState({
  items: seedItems,
  villagers: seedVillagers,
  reviews: seedReviews,
  publishLogs: []
})

function getTodayDateStr() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function useMarketplace() {
  const items = ref(initialState.items)
  const villagers = ref(initialState.villagers)
  const reviews = ref(initialState.reviews)
  const publishLogs = ref(initialState.publishLogs || [])

  watch(
    [items, villagers, reviews, publishLogs],
    () => {
      saveState({
        items: items.value,
        villagers: villagers.value,
        reviews: reviews.value,
        publishLogs: publishLogs.value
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
    const today = getTodayDateStr()
    const fromItems = items.value.filter(
      (item) => item.ownerId === villagerId && item.createdAt === today
    ).length
    const fromLogs = publishLogs.value.filter(
      (log) => log.villagerId === villagerId && log.date === today
    ).length
    return Math.max(fromItems, fromLogs)
  }

  function getRemainingPublishCount(villagerId) {
    const used = getDailyPublishCount(villagerId)
    return Math.max(0, DAILY_PUBLISH_LIMIT - used)
  }

  function canPublishToday(villagerId) {
    return getRemainingPublishCount(villagerId) > 0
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
    const today = getTodayDateStr()
    const owner = villagers.value.find((villager) => villager.id === payload.ownerId)

    if (!canPublishToday(payload.ownerId)) {
      const resetTime = getNextResetTime()
      const error = new Error(
        `今日发布已达上限（${DAILY_PUBLISH_LIMIT}条），请明日再来。\n距离明天零点将重置发布次数，还有约 ${resetTime.hours}小时${resetTime.minutes}分钟。`
      )
      error.code = 'DAILY_LIMIT_EXCEEDED'
      error.resetTime = resetTime
      throw error
    }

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
        timestamp: Date.now()
      },
      ...publishLogs.value
    ]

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
    DAILY_PUBLISH_LIMIT
  }
}

function average(values) {
  if (!values.length) return 0
  return Number((values.reduce((total, value) => total + value, 0) / values.length).toFixed(1))
}
