<template>
  <div>
    <div class="p-2 rounded-xl border-4 m-4 cursor-pointer border-gray-400 hover:bg-gray-800 flex items-center, justify-around" @click="navigateTo('/bucket')">
      <Icon name="i-heroicons:plus-circle" :size="38" />
    </div>
    <BucketsList />
  </div>
</template>

<script lang="ts" setup>

</script>

<style>

</style>