<script setup lang="ts">
import { useMetadataKeysStore } from '@/stores/metadataKeysStore'
import { useMetadataValuesStore } from '@/stores/metadataValuesStore'
import type { MetadataRow } from '@/types/metadataRow'

const rows = defineModel<MetadataRow[]>({ required: true })

const NEW_OPTION = 'New'

const metadataKeysStore = useMetadataKeysStore()
const metadataValuesStore = useMetadataValuesStore()
const metadataKeys = computed(() => metadataKeysStore.metadataKeys)

const addKeyDialog = ref(false)
const newKeyName = ref('')
const addKeyTargetRow = ref<MetadataRow | null>(null)
const keySearchByRowIndex = ref<Record<number, string>>({})

const addValueDialog = ref(false)
const newValueText = ref('')
const addValueTargetRow = ref<MetadataRow | null>(null)
const valueSearchBySlot = ref<Record<string, string>>({})

function createEmptyRow(): MetadataRow {
  return {
    keyName: null,
    values: [],
    pendingValue: null,
    confirmed: false,
    addingValue: false,
    editingValueIndex: null,
  }
}

function ensureTrailingEmptyRow() {
  if (rows.value.length === 0) {
    rows.value.push(createEmptyRow())

    return
  }

  const last = rows.value[rows.value.length - 1]
  if (last.confirmed && !last.addingValue && last.editingValueIndex == null)
    rows.value.push(createEmptyRow())
}

function availableKeysForRow(row: MetadataRow) {
  const used = new Set(
    rows.value
      .filter(item => item !== row && item.keyName)
      .map(item => item.keyName as string),
  )

  return metadataKeys.value.filter(key => !used.has(key.name) || key.name === row.keyName)
}

function keyItemsForRow(row: MetadataRow) {
  return [{ name: NEW_OPTION }, ...availableKeysForRow(row)]
}

function keyForName(name: string | null) {
  if (!name || name === NEW_OPTION)
    return undefined

  return metadataKeys.value.find(key => key.name === name)
}

/** Dropdown options excluding other selected values; keeps current edit value available */
function optionValuesForRow(row: MetadataRow, editingIndex: number | null = null) {
  const key = keyForName(row.keyName)
  const options = metadataValuesStore.valuesForKey(key?.id)

  const selected = new Set(
    row.values.filter((_, index) => index !== editingIndex),
  )

  return options.filter(option => !selected.has(option.value))
}

function valueItemsForRow(row: MetadataRow, editingIndex: number | null = null) {
  return [{ value: NEW_OPTION }, ...optionValuesForRow(row, editingIndex)]
}

function keyItemFilter(itemTitle: string, queryText: string) {
  if (itemTitle === NEW_OPTION)
    return true

  return String(itemTitle).toLowerCase().includes(String(queryText ?? '').toLowerCase())
}

function valueItemFilter(itemTitle: string, queryText: string) {
  if (itemTitle === NEW_OPTION)
    return true

  return String(itemTitle).toLowerCase().includes(String(queryText ?? '').toLowerCase())
}

function canAddValue(row: MetadataRow) {
  return !!row.keyName
}

function valueSearchSlotKey(rowIndex: number, slot: string) {
  return `${rowIndex}:${slot}`
}

function valueSearchForSlot(rowIndex: number, slot: string) {
  return valueSearchBySlot.value[valueSearchSlotKey(rowIndex, slot)] ?? ''
}

function setValueSearchForSlot(rowIndex: number, slot: string, value: string | null) {
  valueSearchBySlot.value = {
    ...valueSearchBySlot.value,
    [valueSearchSlotKey(rowIndex, slot)]: value ?? '',
  }
}

async function onKeySelected(row: MetadataRow) {
  if (row.keyName === NEW_OPTION) {
    row.keyName = null
    openAddKeyDialog(row)

    return
  }

  row.values = []
  row.pendingValue = null
  row.confirmed = false
  row.addingValue = false
  row.editingValueIndex = null

  const key = keyForName(row.keyName)
  if (key?.id != null)
    await metadataValuesStore.ensureValuesForKey(key.id)
}

function onValueSelected(row: MetadataRow) {
  if (!row.pendingValue)
    return

  if (row.pendingValue === NEW_OPTION) {
    row.pendingValue = null
    openAddValueDialog(row)

    return
  }

  if (row.editingValueIndex != null) {
    const index = row.editingValueIndex
    if (row.values.includes(row.pendingValue) && row.values[index] !== row.pendingValue) {
      row.pendingValue = null

      return
    }

    row.values[index] = row.pendingValue
    row.pendingValue = null
    row.editingValueIndex = null
    row.confirmed = true

    return
  }

  if (row.values.includes(row.pendingValue)) {
    row.pendingValue = null

    return
  }

  if (row.addingValue) {
    row.values.push(row.pendingValue)
    row.pendingValue = null
    row.addingValue = false
    row.confirmed = true
    ensureTrailingEmptyRow()

    return
  }

  row.values = [row.pendingValue]
  row.pendingValue = null
  row.confirmed = true
  ensureTrailingEmptyRow()
}

function editValue(row: MetadataRow, index: number) {
  row.addingValue = false
  row.editingValueIndex = index
  row.pendingValue = row.values[index] ?? null
}

function cancelEditValue(row: MetadataRow) {
  row.editingValueIndex = null
  row.pendingValue = null
}

function deleteValue(row: MetadataRow, index: number) {
  row.values.splice(index, 1)
  row.addingValue = false
  row.editingValueIndex = null
  row.pendingValue = null

  if (row.values.length === 0) {
    const rowIndex = rows.value.indexOf(row)
    if (rowIndex !== -1)
      rows.value.splice(rowIndex, 1)

    if (rows.value.length === 0 || rows.value.every(item => item.confirmed && !item.addingValue))
      ensureTrailingEmptyRow()
  }
}

function startAddValue(row: MetadataRow) {
  if (!row.keyName)
    return

  row.editingValueIndex = null
  row.addingValue = true
  row.pendingValue = null
}

function cancelAddValue(row: MetadataRow) {
  row.addingValue = false
  row.pendingValue = null
}

function keySearchForRow(rowIndex: number) {
  return keySearchByRowIndex.value[rowIndex] ?? ''
}

function setKeySearchForRow(rowIndex: number, value: string | null) {
  keySearchByRowIndex.value = {
    ...keySearchByRowIndex.value,
    [rowIndex]: value ?? '',
  }
}

function openAddKeyDialog(row: MetadataRow, suggestedName = '') {
  addKeyTargetRow.value = row
  newKeyName.value = suggestedName.trim()
  addKeyDialog.value = true
}

function openCreateKeyFromSearch(row: MetadataRow, rowIndex: number) {
  openAddKeyDialog(row, keySearchForRow(rowIndex))
}

async function saveNewKey() {
  const name = newKeyName.value.trim()
  if (!name)
    return

  const created = await metadataKeysStore.addMetadataKey(name)
  if (created && addKeyTargetRow.value) {
    addKeyTargetRow.value.keyName = created.name
    addKeyTargetRow.value.values = []
    addKeyTargetRow.value.pendingValue = null
    addKeyTargetRow.value.confirmed = false
    addKeyTargetRow.value.addingValue = false
    addKeyTargetRow.value.editingValueIndex = null
    if (created.id != null)
      await metadataValuesStore.ensureValuesForKey(created.id)
  }

  addKeyDialog.value = false
  addKeyTargetRow.value = null
  newKeyName.value = ''
}

function openAddValueDialog(row: MetadataRow, suggestedValue = '') {
  addValueTargetRow.value = row
  newValueText.value = suggestedValue.trim()
  addValueDialog.value = true
}

function openCreateValueFromSearch(row: MetadataRow, rowIndex: number, slot: string) {
  openAddValueDialog(row, valueSearchForSlot(rowIndex, slot))
}

async function saveNewValue() {
  const value = newValueText.value.trim()
  const row = addValueTargetRow.value
  const key = keyForName(row?.keyName ?? null)

  if (!value || !row || !key)
    return

  const editingIndex = row.editingValueIndex
  const blocked = row.values.filter((_, index) => index !== editingIndex)
  if (blocked.includes(value)) {
    addValueDialog.value = false
    addValueTargetRow.value = null
    newValueText.value = ''

    return
  }

  const created = await metadataValuesStore.addMetadataValue(value, key)
  if (created) {
    row.pendingValue = created.value
    onValueSelected(row)
  }

  addValueDialog.value = false
  addValueTargetRow.value = null
  newValueText.value = ''
}

watch(
  () => rows.value.map(row => row.keyName).join('|'),
  async () => {
    const ids = rows.value
      .map(row => keyForName(row.keyName)?.id)
      .filter((id): id is number => id != null)

    await Promise.all(ids.map(id => metadataValuesStore.ensureValuesForKey(id)))
  },
  { immediate: true },
)
</script>

<template>
  <div class="metadata-rows-editor">
    <table class="metadata-table">
      <tbody>
        <template
          v-for="(row, rowIndex) in rows"
          :key="rowIndex"
        >
          <!-- Confirmed values as separate rows -->
          <template v-if="row.confirmed">
            <tr
              v-for="(value, valueIndex) in row.values"
              :key="`${rowIndex}-${valueIndex}`"
            >
              <td class="metadata-col-key">
                <span
                  v-if="valueIndex === 0"
                  class="text-body-2"
                >{{ row.keyName }}</span>
              </td>

              <td class="metadata-col-value">
                <VAutocomplete
                  v-if="row.editingValueIndex === valueIndex"
                  v-model="row.pendingValue"
                  :search="valueSearchForSlot(rowIndex, `edit-${valueIndex}`)"
                  :items="valueItemsForRow(row, valueIndex)"
                  :custom-filter="valueItemFilter"
                  item-title="value"
                  item-value="value"
                  placeholder="Select value..."
                  density="compact"
                  hide-details
                  @update:search="setValueSearchForSlot(rowIndex, `edit-${valueIndex}`, $event)"
                  @update:model-value="onValueSelected(row)"
                >
                  <template #no-data>
                    <div class="px-3 py-2">
                      <div class="text-medium-emphasis text-caption mb-2">
                        No data available
                      </div>
                      <VBtn
                        size="small"
                        variant="tonal"
                        block
                        @mousedown.prevent
                        @click="openCreateValueFromSearch(row, rowIndex, `edit-${valueIndex}`)"
                      >
                        Create value{{ valueSearchForSlot(rowIndex, `edit-${valueIndex}`).trim() ? `: ${valueSearchForSlot(rowIndex, `edit-${valueIndex}`).trim()}` : '' }}
                      </VBtn>
                    </div>
                  </template>
                </VAutocomplete>
                <span
                  v-else
                  class="text-body-2"
                >{{ value }}</span>
              </td>

              <td class="metadata-col-action">
                <div
                  v-if="row.editingValueIndex === valueIndex"
                  class="d-flex align-center gap-2"
                >
                  <VBtn
                    size="small"
                    variant="tonal"
                    @click="cancelEditValue(row)"
                  >
                    Cancel
                  </VBtn>
                  <VBtn
                    size="small"
                    variant="tonal"
                    @click="openCreateValueFromSearch(row, rowIndex, `edit-${valueIndex}`)"
                  >
                    New value
                  </VBtn>
                </div>
                <div
                  v-else
                  class="d-flex align-center gap-2"
                >
                  <VBtn
                    size="small"
                    variant="tonal"
                    @click="editValue(row, valueIndex)"
                  >
                    Edit
                  </VBtn>
                  <VBtn
                    size="small"
                    variant="tonal"
                    color="error"
                    @click="deleteValue(row, valueIndex)"
                  >
                    Delete
                  </VBtn>
                </div>
              </td>

              <td class="metadata-col-extra">
                <VBtn
                  v-if="valueIndex === 0 && row.editingValueIndex == null && !row.addingValue"
                  size="small"
                  variant="tonal"
                  class="metadata-add-btn"
                  :disabled="!canAddValue(row)"
                  @click="startAddValue(row)"
                >
                  Add
                </VBtn>
              </td>
            </tr>

            <!-- Row for appending another value -->
            <tr v-if="row.addingValue">
              <td class="metadata-col-key" />
              <td class="metadata-col-value">
                <VAutocomplete
                  v-model="row.pendingValue"
                  :search="valueSearchForSlot(rowIndex, 'append')"
                  :items="valueItemsForRow(row)"
                  :custom-filter="valueItemFilter"
                  item-title="value"
                  item-value="value"
                  placeholder="Select value..."
                  density="compact"
                  hide-details
                  @update:search="setValueSearchForSlot(rowIndex, 'append', $event)"
                  @update:model-value="onValueSelected(row)"
                >
                  <template #no-data>
                    <div class="px-3 py-2">
                      <div class="text-medium-emphasis text-caption mb-2">
                        No data available
                      </div>
                      <VBtn
                        size="small"
                        variant="tonal"
                        block
                        @mousedown.prevent
                        @click="openCreateValueFromSearch(row, rowIndex, 'append')"
                      >
                        Create value{{ valueSearchForSlot(rowIndex, 'append').trim() ? `: ${valueSearchForSlot(rowIndex, 'append').trim()}` : '' }}
                      </VBtn>
                    </div>
                  </template>
                </VAutocomplete>
              </td>
              <td class="metadata-col-action">
                <VBtn
                  size="small"
                  variant="tonal"
                  @click="cancelAddValue(row)"
                >
                  Cancel
                </VBtn>
              </td>
              <td class="metadata-col-extra">
                <VBtn
                  size="small"
                  variant="tonal"
                  @click="openCreateValueFromSearch(row, rowIndex, 'append')"
                >
                  New value
                </VBtn>
              </td>
            </tr>
          </template>

          <!-- Editable / new key row -->
          <tr v-else>
            <td class="metadata-col-key">
              <VAutocomplete
                v-model="row.keyName"
                :search="keySearchForRow(rowIndex)"
                :items="keyItemsForRow(row)"
                :custom-filter="keyItemFilter"
                item-title="name"
                item-value="name"
                placeholder="Select key..."
                density="compact"
                hide-details
                @update:search="setKeySearchForRow(rowIndex, $event)"
                @update:model-value="onKeySelected(row)"
              >
                <template #no-data>
                  <div class="px-3 py-2">
                    <div class="text-medium-emphasis text-caption mb-2">
                      No data available
                    </div>
                    <VBtn
                      size="small"
                      variant="tonal"
                      block
                      @mousedown.prevent
                      @click="openCreateKeyFromSearch(row, rowIndex)"
                    >
                      Create key{{ keySearchForRow(rowIndex).trim() ? `: ${keySearchForRow(rowIndex).trim()}` : '' }}
                    </VBtn>
                  </div>
                </template>
              </VAutocomplete>
            </td>
            <td class="metadata-col-value">
              <VAutocomplete
                v-if="row.keyName"
                v-model="row.pendingValue"
                :search="valueSearchForSlot(rowIndex, 'new')"
                :items="valueItemsForRow(row)"
                :custom-filter="valueItemFilter"
                item-title="value"
                item-value="value"
                placeholder="Select value..."
                density="compact"
                hide-details
                @update:search="setValueSearchForSlot(rowIndex, 'new', $event)"
                @update:model-value="onValueSelected(row)"
              >
                <template #no-data>
                  <div class="px-3 py-2">
                    <div class="text-medium-emphasis text-caption mb-2">
                      No data available
                    </div>
                    <VBtn
                      size="small"
                      variant="tonal"
                      block
                      @mousedown.prevent
                      @click="openCreateValueFromSearch(row, rowIndex, 'new')"
                    >
                      Create value{{ valueSearchForSlot(rowIndex, 'new').trim() ? `: ${valueSearchForSlot(rowIndex, 'new').trim()}` : '' }}
                    </VBtn>
                  </div>
                </template>
              </VAutocomplete>
            </td>
            <td class="metadata-col-action">
              <VBtn
                v-if="!row.keyName"
                size="small"
                variant="tonal"
                block
                @click="openCreateKeyFromSearch(row, rowIndex)"
              >
                Add key
              </VBtn>
            </td>
            <td class="metadata-col-extra">
              <VBtn
                v-if="row.keyName"
                size="small"
                variant="tonal"
                @click="openCreateValueFromSearch(row, rowIndex, 'new')"
              >
                New value
              </VBtn>
            </td>
          </tr>
        </template>
      </tbody>
    </table>

    <VDialog
      v-model="addKeyDialog"
      max-width="420px"
    >
      <VCard title="Add metadata key">
        <VCardText>
          <VTextField
            v-model="newKeyName"
            label="Key name"
            autofocus
            @keyup.enter="saveNewKey"
          />
        </VCardText>
        <VCardText>
          <div class="d-flex gap-4 justify-end">
            <VBtn
              variant="outlined"
              @click="addKeyDialog = false"
            >
              Cancel
            </VBtn>
            <VBtn
              color="success"
              :disabled="!newKeyName.trim()"
              @click="saveNewKey"
            >
              Save
            </VBtn>
          </div>
        </VCardText>
      </VCard>
    </VDialog>

    <VDialog
      v-model="addValueDialog"
      max-width="420px"
    >
      <VCard title="Add metadata value">
        <VCardText>
          <VTextField
            v-model="newValueText"
            label="Value"
            autofocus
            @keyup.enter="saveNewValue"
          />
        </VCardText>
        <VCardText>
          <div class="d-flex gap-4 justify-end">
            <VBtn
              variant="outlined"
              @click="addValueDialog = false"
            >
              Cancel
            </VBtn>
            <VBtn
              color="success"
              :disabled="!newValueText.trim()"
              @click="saveNewValue"
            >
              Save
            </VBtn>
          </div>
        </VCardText>
      </VCard>
    </VDialog>
  </div>
</template>

<style scoped>
.metadata-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0 8px;
  table-layout: fixed;
}

.metadata-col-key {
  width: 24%;
  padding-right: 8px;
  vertical-align: middle;
}

.metadata-col-value {
  width: 28%;
  padding-right: 8px;
  vertical-align: middle;
}

.metadata-col-action {
  width: 180px;
  padding-right: 8px;
  vertical-align: middle;
}

.metadata-col-extra {
  width: auto;
  vertical-align: middle;
}

.metadata-add-btn {
  margin-left: 24px;
}
</style>
