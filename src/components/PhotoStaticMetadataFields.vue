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

const place = defineModel<string>('place', { default: '' })
const name = defineModel<string>('name', { default: '' })
const people = defineModel<string[]>('people', { default: () => [] })

const metadataKeysStore = useMetadataKeysStore()
const metadataValuesStore = useMetadataValuesStore()
const ready = ref(false)

const newDialog = ref(false)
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

  const personId = keyByName(PHOTO_PERSON_KEY)?.id
  if (personId != null)
    await metadataValuesStore.ensureValuesForKey(personId)

  ready.value = true
}

function peopleItems() {
  const key = keyByName(PHOTO_PERSON_KEY)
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

function openNewPersonDialog() {
  newDialogValue.value = ''
  newDialog.value = true
}

async function saveNewPerson() {
  const trimmed = newDialogValue.value.trim()
  if (!trimmed)
    return

  await ensureCatalogValue(PHOTO_PERSON_KEY, trimmed)
  if (!people.value.includes(trimmed))
    people.value = [...people.value, trimmed]

  newDialog.value = false
  newDialogValue.value = ''
}

async function onPeopleUpdate(value: unknown) {
  const raw = (Array.isArray(value) ? value : [])
    .map(item => String(item).trim())
    .filter(Boolean)

  if (raw.includes(NEW_OPTION)) {
    people.value = raw.filter(item => item !== NEW_OPTION)
    openNewPersonDialog()

    return
  }

  people.value = raw
  await Promise.all(raw.map(person => ensureCatalogValue(PHOTO_PERSON_KEY, person)))
}

onMounted(ensureKeys)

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
        <VTextField
          v-model="place"
          label="Place"
          clearable
          hide-details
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
          :items="peopleItems()"
          label="People"
          chips
          closable-chips
          multiple
          clearable
          hide-details
          :disabled="!ready"
          @update:model-value="onPeopleUpdate"
        />
      </VCol>
    </VRow>

    <VDialog
      v-model="newDialog"
      max-width="420px"
    >
      <VCard title="New person">
        <VCardText>
          <VTextField
            v-model="newDialogValue"
            label="Name"
            autofocus
            @keyup.enter="saveNewPerson"
          />
        </VCardText>
        <VCardText>
          <div class="d-flex gap-4 justify-end">
            <VBtn
              variant="outlined"
              @click="newDialog = false"
            >
              Cancel
            </VBtn>
            <VBtn
              color="success"
              :disabled="!newDialogValue.trim()"
              @click="saveNewPerson"
            >
              Save
            </VBtn>
          </div>
        </VCardText>
      </VCard>
    </VDialog>
  </div>
</template>
