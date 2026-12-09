<script setup lang="ts">
import DatePicker from 'primevue/datepicker'
import { isValid, parse } from 'date-fns'

defineOptions({ inheritAttrs: false })

const model = defineModel<Date | Date[] | null>({ default: null })

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter')
    return

  const target = event.target as HTMLInputElement | null
  const raw = target?.value?.trim() ?? ''
  if (!raw) {
    model.value = null
    target?.blur()

    return
  }

  const parsed = parse(raw, 'dd/MM/yyyy', new Date())
  if (isValid(parsed)) {
    model.value = parsed
    event.preventDefault()
    target?.blur()
  }
}
</script>

<template>
  <DatePicker
    v-model="model"
    v-bind="$attrs"
    date-format="dd/mm/yy"
    placeholder="dd/MM/yyyy"
    :manual-input="true"
    @keydown="onKeydown"
  />
</template>
