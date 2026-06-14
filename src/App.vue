<script setup>
import { computed, ref } from 'vue'
import AppHeader from './components/AppHeader.vue'
import FilterPanel from './components/FilterPanel.vue'
import ItemBoard from './components/ItemBoard.vue'
import ItemDetail from './components/ItemDetail.vue'
import Leaderboard from './components/Leaderboard.vue'
import PublishForm from './components/PublishForm.vue'
import StatsStrip from './components/StatsStrip.vue'
import { useMarketplace } from './composables/useMarketplace'
import { DEFAULT_FILTERS } from './constants/options'

const {
  items,
  villagers,
  addItem,
  addReview,
  updateItemStatus,
  getOwner,
  getItemAverageRating,
  leaderboard,
  marketStats,
  getRemainingPublishCount,
  canPublishToday,
  getNextResetTime,
  isTimeSkewed,
  DAILY_PUBLISH_LIMIT
} = useMarketplace()

const filters = ref({ ...DEFAULT_FILTERS })
const selectedItemId = ref(null)
const activePanel = ref('detail')
const publishError = ref('')
const publishFormRef = ref(null)

const filteredItems = computed(() => {
  return items.value.filter((item) => {
    const categoryMatch = filters.value.category === '全部' || item.category === filters.value.category
    const villageMatch = filters.value.village === '全部' || item.village === filters.value.village
    const statusMatch = filters.value.status === '全部' || item.status === filters.value.status
    const searchText = filters.value.keyword.trim().toLowerCase()
    const keywordMatch =
      !searchText ||
      item.name.toLowerCase().includes(searchText) ||
      item.expected.toLowerCase().includes(searchText) ||
      item.description.toLowerCase().includes(searchText)

    return categoryMatch && villageMatch && statusMatch && keywordMatch
  })
})

const selectedItem = computed(() => {
  return items.value.find((item) => item.id === selectedItemId.value) ?? filteredItems.value[0] ?? null
})

function selectItem(itemId) {
  selectedItemId.value = itemId
  activePanel.value = 'detail'
}

function showPublishPanel() {
  activePanel.value = 'publish'
  publishError.value = ''
}

function handleCreateItem(payload) {
  try {
    publishError.value = ''
    const created = addItem(payload)
    selectedItemId.value = created.id
    activePanel.value = 'detail'
    if (publishFormRef.value) {
      publishFormRef.value.resetForm()
    }
  } catch (error) {
    publishError.value = error.message
  }
}
</script>

<template>
  <div class="app-shell">
    <AppHeader @publish="showPublishPanel" />

    <main class="layout">
      <section class="board-column">
        <StatsStrip :stats="marketStats" />
        <FilterPanel v-model="filters" />
        <ItemBoard
          :items="filteredItems"
          :selected-item-id="selectedItem?.id"
          :get-owner="getOwner"
          :get-rating="getItemAverageRating"
          @select="selectItem"
        />
      </section>

      <aside class="side-column">
        <div class="panel-tabs" role="tablist" aria-label="功能面板">
          <button
            type="button"
            :class="{ active: activePanel === 'detail' }"
            @click="activePanel = 'detail'"
          >
            物品详情
          </button>
          <button
            type="button"
            :class="{ active: activePanel === 'publish' }"
            @click="activePanel = 'publish'"
          >
            发布物品
          </button>
          <button
            type="button"
            :class="{ active: activePanel === 'leaderboard' }"
            @click="activePanel = 'leaderboard'"
          >
            热心榜
          </button>
        </div>

        <ItemDetail
          v-if="activePanel === 'detail'"
          :item="selectedItem"
          :owner="selectedItem ? getOwner(selectedItem.ownerId) : null"
          :average-rating="selectedItem ? getItemAverageRating(selectedItem.id) : 0"
          :villagers="villagers"
          @status-change="updateItemStatus"
          @review="addReview"
        />
        <PublishForm
          ref="publishFormRef"
          v-else-if="activePanel === 'publish'"
          :villagers="villagers"
          :get-remaining-count="getRemainingPublishCount"
          :can-publish="canPublishToday"
          :daily-limit="DAILY_PUBLISH_LIMIT"
          :error-message="publishError"
          :is-time-skewed="isTimeSkewed()"
          @create="handleCreateItem"
        />
        <Leaderboard v-else :villagers="leaderboard" />
      </aside>
    </main>
  </div>
</template>
