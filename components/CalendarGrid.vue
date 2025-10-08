<template>
  <div class="rounded-lg shadow-lg p-6">
    <!-- Calendar Header -->
    <div class="flex items-center justify-between mb-6">
      <button 
        @click="previousMonth"
        class="p-2 hover:bg-gray-600 rounded-full transition-colors"
      >
        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
        </svg>
      </button>
      
      <h2 class="text-xl font-semibold">
        {{ monthNames[currentMonth] }} {{ currentYear }}
      </h2>
      
      <button 
        @click="nextMonth"
        class="p-2 hover:bg-gray-600 rounded-full transition-colors"
      >
        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
        </svg>
      </button>
    </div>

    <!-- Days of Week Header -->
    <div class="grid grid-cols-7 gap-1 mb-2">
      <div 
        v-for="day in dayNames" 
        :key="day"
        class="text-center text-lg font-medium py-2"
      >
        {{ day }}
      </div>
    </div>

    <!-- Calendar Grid -->
    <div class="grid grid-cols-7 gap-1">
      <div
        v-for="date in calendarDays"
        :key="`${date.month}-${date.day}`"
        :class="[
          'min-h-40 p-2 border-3 rounded-lg transition-all',
          {
            'text-gray-400': !date.isCurrentMonth,
            'border-gray-200': date.isCurrentMonth && !date.isToday,
            'border-blue-300': date.isToday,
          }
        ]"
      >
        <!-- Date number -->
        <div class="text-lg font-medium mb-1">
          {{ date.day }}
        </div>
        
        <!-- Content area for your data -->
        <div class="text-xs space-y-1">
          <slot 
            :date="date" 
            :dateString="formatDateString(date)"
            :userData="getUserDataForDate(date)"
          >
            <!-- Default content - you can override this with your own -->
            <!-- <div v-if="getUserDataForDate(date)" class="space-y-1">
              <div 
                v-for="item in getUserDataForDate(date)" 
                :key="item.id"
                class="bg-blue-100 text-blue-800 px-2 py-1 rounded text-xs truncate"
              >
                {{ item.title }}
              </div>
            </div> -->
            <ClientOnly>
              <CalendarGridCell :date="formatDateString(date)" />
            </ClientOnly>
          </slot>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'

// Props
const props = defineProps({
  userData: {
    type: Object,
    default: () => ({})
  },
  initialMonth: {
    type: Number,
    default: () => new Date().getMonth()
  },
  initialYear: {
    type: Number,
    default: () => new Date().getFullYear()
  }
})

// Emits
const emit = defineEmits(['monthChange'])

// Reactive state
const today = new Date()
const currentMonth = ref(props.initialMonth)
const currentYear = ref(props.initialYear)

// Constants
const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]

const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// Computed properties
const calendarDays = computed(() => {
  const year = currentYear.value
  const month = currentMonth.value
  
  // First day of the month
  const firstDay = new Date(year, month, 1)
  
  // Start from the Sunday before the first day of the month
  const startDate = new Date(firstDay)
  startDate.setDate(startDate.getDate() - firstDay.getDay())
  
  // Generate 42 days (6 weeks)
  const days = []
  const currentDate = new Date(startDate)
  
  for (let i = 0; i < 42; i++) {
    const isCurrentMonth = currentDate.getMonth() === month
    const isToday = isSameDay(currentDate, today)
    
    days.push({
      date: new Date(currentDate),
      day: currentDate.getDate(),
      month: currentDate.getMonth(),
      year: currentDate.getFullYear(),
      isCurrentMonth,
      isToday
    })
    
    currentDate.setDate(currentDate.getDate() + 1)
  }
  
  return days
})

// Helper functions
const isSameDay = (date1, date2) => {
  return date1.getDate() === date2.getDate() &&
         date1.getMonth() === date2.getMonth() &&
         date1.getFullYear() === date2.getFullYear()
}

const formatDateString = (dateObj) => {
  return `${dateObj.year}-${String(dateObj.month + 1).padStart(2, '0')}-${String(dateObj.day).padStart(2, '0')}`
}

const getUserDataForDate = (dateObj) => {
  const dateString = formatDateString(dateObj)
  return props.userData[dateString] || null
}

// Event handlers
const previousMonth = () => {
  if (currentMonth.value === 0) {
    currentMonth.value = 11
    currentYear.value--
  } else {
    currentMonth.value--
  }
  emit('monthChange', { month: currentMonth.value, year: currentYear.value })
}

const nextMonth = () => {
  if (currentMonth.value === 11) {
    currentMonth.value = 0
    currentYear.value++
  } else {
    currentMonth.value++
  }
  emit('monthChange', { month: currentMonth.value, year: currentYear.value })
}
</script>