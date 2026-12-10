<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useMetadataKeysStore } from '@/stores/metadataKeysStore'
import { useMetadataValuesStore } from '@/stores/metadataValuesStore'
import {
  PHOTO_NAME_KEY,
  PHOTO_PERSON_KEY,
  PHOTO_PLACE_KEY,
} from '@/utils/photoMetadata'
import type { MetadataKey } from '@/types/metadataKey'

const NEW_OPTION = 'New'

const places = defineModel<string[]>('places', { default: () => [] })
const name = defineModel<string>('name', { default: '' })
const people = defineModel<string[]>('people', { default: () => [] })

const metadataKeysStore = useMetadataKeysStore()
const metadataValuesStore = useMetadataValuesStore()
const ready = ref(false)

type NewDialogKind = 'place' | 'person' | null
const newDialogKind = ref<NewDialogKind>(null)
const newDialogValue = ref('')

const REQUIRED_KEYS = [PHOTO_PLACE_KEY, PHOTO_NAME_KEY, PHOTO_PERSON_KEY]

function keyByName(keyName: string) {
  return metadataKeysStore.metadataKeys.find(item => item.name === keyName)
}

async function ensureKeys() {
  await metadataKeysStore.getMetadataKeys()
  for (const keyName of REQUIRED_KEYS) {
    if (!keyByName(keyName))
      await metadataKeysStore.addMetadataKey(keyName)
  }

  await Promise.all([
    ensureValuesLoaded(PHOTO_PLACE_KEY),
    ensureValuesLoaded(PHOTO_PERSON_KEY),
  ])

  ready.value = true
}

async function ensureValuesLoaded(keyName: string) {
  const id = keyByName(keyName)?.id
  if (id != null)
    await metadataValuesStore.ensureValuesForKey(id)
}

function catalogItems(keyName: string) {
  const key = keyByName(keyName)
  const options = metadataValuesStore.valuesForKey(key?.id).map(item => item.value)

  return [NEW_OPTION, ...options]
}

async function ensureCatalogValue(keyName: string, value: string) {
  const trimmed = value.trim()
  if (!trimmed || trimmed === NEW_OPTION)
    return

  const key = keyByName(keyName) as MetadataKey | undefined
  if (!key?.id)
    return

  const existing = metadataValuesStore.valuesForKey(key.id)
  if (existing.some(item => item.value.toLowerCase() === trimmed.toLowerCase()))
    return

  await metadataValuesStore.addMetadataValue(trimmed, key)
}

function openNewDialog(kind: Exclude<NewDialogKind, null>) {
  newDialogKind.value = kind
  newDialogValue.value = ''
}

function closeNewDialog() {
  newDialogKind.value = null
  newDialogValue.value = ''
}

async function saveNewCatalogValue() {
  const trimmed = newDialogValue.value.trim()
  const kind = newDialogKind.value
  if (!trimmed || !kind)
    return

  const keyName = kind === 'place' ? PHOTO_PLACE_KEY : PHOTO_PERSON_KEY
  const model = kind === 'place' ? places : people

  await ensureCatalogValue(keyName, trimmed)
  if (!model.value.includes(trimmed))
    model.value = [...model.value, trimmed]

  closeNewDialog()
}

async function onListUpdate(
  keyName: string,
  model: typeof places | typeof people,
  value: unknown,
  kind: Exclude<NewDialogKind, null>,
) {
  const raw = (Array.isArray(value) ? value : [])
    .map(item => String(item).trim())
    .filter(Boolean)

  if (raw.includes(NEW_OPTION)) {
    model.value = raw.filter(item => item !== NEW_OPTION)
    openNewDialog(kind)

    return
  }

  model.value = raw
  await Promise.all(raw.map(item => ensureCatalogValue(keyName, item)))
}

onMounted(ensureKeys)

watch(
  () => keyByName(PHOTO_PLACE_KEY)?.id,
  async id => {
    if (id != null)
      await metadataValuesStore.ensureValuesForKey(id)
  },
)

watch(
  () => keyByName(PHOTO_PERSON_KEY)?.id,
  async id => {
    if (id != null)
      await metadataValuesStore.ensureValuesForKey(id)
  },
)
</script>

<template>
  <div>
    <VRow>
      <VCol
        cols="12"
        md="4"
      >
        <VSelect
          :model-value="places"
          :items="catalogItems(PHOTO_PLACE_KEY)"
          label="Places"
          chips
          closable-chips
          multiple
          clearable
          hide-details
          :disabled="!ready"
          @update:model-value="onListUpdate(PHOTO_PLACE_KEY, places, $event, 'place')"
        />
      </VCol>
      <VCol
        cols="12"
        md="4"
      >
        <VTextField
          v-model="name"
          label="Name"
          clearable
          hide-details
        />
      </VCol>
      <VCol
        cols="12"
        md="4"
      >
        <VSelect
          :model-value="people"
          :items="catalogItems(PHOTO_PERSON_KEY)"
          label="People"
          chips
          closable-chips
          multiple
          clearable
          hide-details
          :disabled="!ready"
          @update:model-value="onListUpdate(PHOTO_PERSON_KEY, people, $event, 'person')"
        />
      </VCol>
    </VRow>

    <VDialog
      :model-value="newDialogKind != null"
      max-width="420px"
      @update:model-value="value => { if (!value) closeNewDialog() }"
    >
      <VCard :title="newDialogKind === 'place' ? 'New place' : 'New person'">
        <VCardText>
          <VTextField
            v-model="newDialogValue"
            :label="newDialogKind === 'place' ? 'Place' : 'Name'"
            autofocus
            @keyup.enter="saveNewCatalogValue"
          />
        </VCardText>
        <VCardText>
          <div class="d-flex gap-4 justify-end">
            <VBtn
              variant="outlined"
              @click="closeNewDialog"
            >
              Cancel
            </VBtn>
            <VBtn
              color="success"
              :disabled="!newDialogValue.trim()"
              @click="saveNewCatalogValue"
            >
              Save
            </VBtn>
          </div>
        </VCardText>
      </VCard>
    </VDialog>
  </div>
</template>
