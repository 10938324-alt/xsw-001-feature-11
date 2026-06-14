<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { CATEGORIES, CONDITIONS, EXCHANGE_TYPES } from '../constants/options'
import { fileToBase64 } from '../utils/fileToBase64'

const DRAFT_STORAGE_KEY = 'village-swap-board:publish-draft'

const props = defineProps({
  villagers: {
    type: Array,
    required: true
  },
  getRemainingCount: {
    type: Function,
    required: true
  },
  canPublish: {
    type: Function,
    required: true
  },
  dailyLimit: {
    type: Number,
    required: true
  },
  errorMessage: {
    type: String,
    default: ''
  },
  isTimeSkewed: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['create', 'success'])

const form = reactive(createEmptyForm(props.villagers[0]?.id ?? ''))
const isReadingFile = ref(false)
const remainingCount = ref(0)
const countdownTimer = ref(null)
const draftTimer = ref(null)

const canSubmit = computed(() => {
  return remainingCount.value > 0 && !isReadingFile.value
})

const usedCount = computed(() => {
  return props.dailyLimit - remainingCount.value
})

function updateRemainingCount() {
  remainingCount.value = props.getRemainingCount(form.ownerId)
}

function setupCountdown() {
  if (countdownTimer.value) {
    clearInterval(countdownTimer.value)
  }
  countdownTimer.value = setInterval(() => {
    updateRemainingCount()
  }, 60000)
}

function loadDraft() {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY)
    if (!raw) return
    const draft = JSON.parse(raw)
    if (draft && typeof draft === 'object') {
      Object.assign(form, {
        ownerId: draft.ownerId || form.ownerId,
        name: draft.name || '',
        category: draft.category || '农具',
        condition: draft.condition || '较新',
        exchangeType: draft.exchangeType || '现金',
        expected: draft.expected || '',
        contact: draft.contact || '',
        description: draft.description || '',
        photo: draft.photo || ''
      })
    }
  } catch {
  }
}

function saveDraft() {
  try {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ ...form }))
  } catch {
  }
}

function clearDraft() {
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY)
  } catch {
  }
}

function scheduleSaveDraft() {
  if (draftTimer.value) {
    clearTimeout(draftTimer.value)
  }
  draftTimer.value = setTimeout(() => {
    saveDraft()
  }, 500)
}

watch(
  () => form.ownerId,
  () => {
    updateRemainingCount()
    scheduleSaveDraft()
  }
)

watch(
  () => props.errorMessage,
  (newVal) => {
    if (newVal) {
      updateRemainingCount()
    }
  }
)

watch(
  () => [form.name, form.category, form.condition, form.exchangeType, form.expected, form.contact, form.description, form.photo],
  () => {
    scheduleSaveDraft()
  },
  { deep: true }
)

onMounted(() => {
  loadDraft()
  updateRemainingCount()
  setupCountdown()
})

onBeforeUnmount(() => {
  if (countdownTimer.value) {
    clearInterval(countdownTimer.value)
  }
  if (draftTimer.value) {
    clearTimeout(draftTimer.value)
  }
  saveDraft()
})

async function handlePhoto(event) {
  const file = event.target.files?.[0]
  if (!file) return

  isReadingFile.value = true
  form.photo = await fileToBase64(file)
  isReadingFile.value = false
}

function submit() {
  if (!canSubmit.value) return
  emit('create', { ...form })
}

function resetForm() {
  Object.assign(form, createEmptyForm(form.ownerId))
  clearDraft()
  updateRemainingCount()
}

function createEmptyForm(ownerId) {
  return {
    ownerId,
    name: '',
    category: '农具',
    condition: '较新',
    exchangeType: '现金',
    expected: '',
    contact: '',
    description: '',
    photo: ''
  }
}

defineExpose({
  resetForm
})
</script>

<template>
  <form class="publish-form" @submit.prevent="submit">
    <h2>发布闲置物品</h2>

    <div v-if="isTimeSkewed" class="warning-alert">
      <p>⚠️ 检测到系统时间可能不准确，可能影响每日发布次数的计算。<br>请确保设备时间设置正确，以保证公平使用。</p>
    </div>

    <div class="quota-info" :class="{ 'quota-warn': remainingCount <= 1, 'quota-full': remainingCount === 0 }">
      <div class="quota-bar">
        <div class="quota-used" :style="{ width: `${(usedCount / dailyLimit) * 100}%` }"></div>
      </div>
      <p>
        <span v-if="remainingCount > 0">
          今日还可发布 <strong>{{ remainingCount }}</strong> 条（已发 {{ usedCount }}/{{ dailyLimit }}）
        </span>
        <span v-else>
          今日发布次数已用完（{{ dailyLimit }}/{{ dailyLimit }}）
        </span>
      </p>
    </div>

    <div v-if="errorMessage" class="error-alert">
      <p>{{ errorMessage }}</p>
    </div>

    <label>
      <span>发布者</span>
      <select v-model="form.ownerId" required :disabled="remainingCount === 0">
        <option v-for="villager in villagers" :key="villager.id" :value="villager.id">
          {{ villager.name }} · {{ villager.village }}
        </option>
      </select>
    </label>

    <label>
      <span>物品名称</span>
      <input
        v-model.trim="form.name"
        required
        maxlength="32"
        placeholder="例如：旧木桌、喷雾器"
        :disabled="remainingCount === 0"
      />
    </label>

    <div class="form-grid">
      <label>
        <span>分类</span>
        <select v-model="form.category" :disabled="remainingCount === 0">
          <option v-for="category in CATEGORIES" :key="category">{{ category }}</option>
        </select>
      </label>
      <label>
        <span>新旧程度</span>
        <select v-model="form.condition" :disabled="remainingCount === 0">
          <option v-for="condition in CONDITIONS" :key="condition">{{ condition }}</option>
        </select>
      </label>
    </div>

    <label>
      <span>期望交换方式</span>
      <select v-model="form.exchangeType" :disabled="remainingCount === 0">
        <option v-for="type in EXCHANGE_TYPES" :key="type">{{ type }}</option>
      </select>
    </label>

    <label>
      <span>期望价格或交换物品</span>
      <input
        v-model.trim="form.expected"
        required
        maxlength="60"
        placeholder="例如：50元、换小推车、免费自取"
        :disabled="remainingCount === 0"
      />
    </label>

    <label>
      <span>联系方式</span>
      <input
        v-model.trim="form.contact"
        required
        maxlength="40"
        placeholder="姓名和电话"
        :disabled="remainingCount === 0"
      />
    </label>

    <label>
      <span>物品说明</span>
      <textarea
        v-model.trim="form.description"
        required
        rows="4"
        maxlength="140"
        :disabled="remainingCount === 0"
      ></textarea>
    </label>

    <label class="file-input">
      <span>物品照片</span>
      <input accept="image/*" type="file" @change="handlePhoto" :disabled="remainingCount === 0" />
      <small>{{ isReadingFile ? '正在读取照片...' : '可选，照片会以 base64 存到本地浏览器' }}</small>
    </label>

    <div v-if="form.photo" class="preview-photo">
      <img :src="form.photo" alt="上传照片预览" />
    </div>

    <button type="submit" class="primary-action" :disabled="!canSubmit">
      <span v-if="remainingCount > 0">登记到集市</span>
      <span v-else>明日再来</span>
    </button>
  </form>
</template>
