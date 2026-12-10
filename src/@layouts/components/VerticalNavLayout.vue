<script lang="ts" setup>
import { VerticalNav } from '@layouts/components'
import { useLayoutConfigStore } from '@layouts/stores/config'
import type { VerticalNavItems } from '@layouts/types'

interface Props {
  navItems: VerticalNavItems
  verticalNavAttrs?: {
    wrapper?: string
    wrapperProps?: Record<string, unknown>
  }
}

const props = withDefaults(defineProps<Props>(), {
  verticalNavAttrs: () => ({}),
})

const { width: windowWidth } = useWindowSize()
const configStore = useLayoutConfigStore()

const isOverlayNavActive = ref(false)
const isLayoutOverlayVisible = ref(false)
const toggleIsOverlayNavActive = useToggle(isOverlayNavActive)

// ℹ️ This is alternative to below two commented watcher
// We want to show overlay if overlay nav is visible and want to hide overlay if overlay is hidden and vice versa.
syncRef(isOverlayNavActive, isLayoutOverlayVisible)

// watch(isOverlayNavActive, value => {
//   // Sync layout overlay with overlay nav
//   isLayoutOverlayVisible.value = value
// })

// watch(isLayoutOverlayVisible, value => {
//   // If overlay is closed via click, close hide overlay nav
//   if (!value) isOverlayNavActive.value = false
// })

// ℹ️ Hide overlay if user open overlay nav in <md and increase the window width without closing overlay nav
watch(windowWidth, () => {
  if (!configStore.isLessThanOverlayNavBreakpoint && isLayoutOverlayVisible.value)
    isLayoutOverlayVisible.value = false
})

const verticalNavAttrs = computed(() => {
  const vNavAttrs = toRef(props, 'verticalNavAttrs')

  const {
    wrapper: verticalNavWrapper,
    wrapperProps: verticalNavWrapperProps,
    ...additionalVerticalNavAttrs
  } = vNavAttrs.value

  return {
    verticalNavWrapper,
    verticalNavWrapperProps,
    additionalVerticalNavAttrs,
  }
})
</script>

<template>
  <div
    class="layout-wrapper"
    :class="configStore._layoutClasses"
  >
    <component
      :is="verticalNavAttrs.verticalNavWrapper ? verticalNavAttrs.verticalNavWrapper : 'div'"
      v-bind="verticalNavAttrs.verticalNavWrapperProps"
      class="vertical-nav-wrapper"
    >
      <VerticalNav
        :is-overlay-nav-active="isOverlayNavActive"
        :toggle-is-overlay-nav-active="toggleIsOverlayNavActive"
        :nav-items="props.navItems"
        v-bind="{ ...verticalNavAttrs.additionalVerticalNavAttrs }"
      >
        <template #nav-header>
          <slot name="vertical-nav-header" />
        </template>
        <template #before-nav-items>
          <slot name="before-vertical-nav-items" />
        </template>
        <template #after-nav-items>
          <slot name="after-vertical-nav-items" />
        </template>
      </VerticalNav>
    </component>
    <div class="layout-content-wrapper">
      <!-- One shared width for toolbar + page + footer (avoids header spanning past page when CSS boxed rules don’t match) -->
      <div class="layout-content-capped">
        <header
          class="layout-navbar"
          :class="[{ 'navbar-blur': configStore.isNavbarBlurEnabled }]"
        >
          <div class="navbar-content-container">
            <slot
              name="navbar"
              :toggle-vertical-overlay-nav-active="toggleIsOverlayNavActive"
            />
          </div>
        </header>
        <div
          v-if="$slots['entity-nav']"
          class="layout-entity-nav"
        >
          <slot name="entity-nav" />
        </div>
        <main class="layout-page-content">
          <div class="page-content-container">
            <slot />
          </div>
        </main>
        <footer class="layout-footer">
          <div class="footer-content-container">
            <slot name="footer" />
          </div>
        </footer>
      </div>
    </div>
    <div
      class="layout-overlay"
      :class="[{ visible: isLayoutOverlayVisible }]"
      @click="() => { isLayoutOverlayVisible = !isLayoutOverlayVisible }"
    />
  </div>
</template>

<style lang="scss">
@use "@configured-variables" as variables;
@use "@layouts/styles/placeholders";
@use "@layouts/styles/mixins";

.layout-wrapper.layout-nav-type-vertical {
  // TODO(v2): Check why we need height in vertical nav & min-height in horizontal nav
  block-size: 100%;
  // Fixed vertical nav is out of flow — use flex so only `.layout-content-wrapper` consumes width
  display: flex;
  flex-flow: row nowrap;
  align-items: stretch;

  .vertical-nav-wrapper {
    flex: 0 0 0;
    inline-size: 0;
    min-inline-size: 0;
    overflow: visible;
  }

  .layout-content-wrapper {
    display: flex;
    // flex-basis 0: width comes from the viewport column, not from wide page/table content
    flex: 1 1 0%;
    flex-direction: column;
    min-inline-size: 0;
    min-block-size: 100dvh;
    box-sizing: border-box;
    transition: padding-inline-start 0.2s ease-in-out;
    will-change: padding-inline-start;

    @media screen and (min-width: 1280px) {
      padding-inline-start: variables.$layout-vertical-nav-width;
    }
  }

  // Shared column: navbar + main + footer use the same max width (toolbar right edge = content right edge)
  .layout-content-capped {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-inline-size: 0;
    inline-size: 100%;
    max-inline-size: 100%;
    box-sizing: border-box;
  }

  &.layout-content-width-boxed .layout-content-capped {
    max-inline-size: variables.$layout-boxed-content-width;
  }

  &.search-layout-full-width.layout-content-width-boxed {
    .layout-content-capped {
      flex: 1 1 auto;
      inline-size: 100%;
      max-inline-size: 100%;
    }
  }

  // Cap wrapper owns width — children must stay within it (never `max-inline-size: none`,
  // which let wide tables expand the page and clip the navbar / entity nav).
  .layout-content-capped .layout-navbar,
  .layout-content-capped .layout-entity-nav,
  .layout-content-capped .layout-page-content,
  .layout-content-capped .layout-footer {
    flex-shrink: 0;
    box-sizing: border-box;
    inline-size: 100%;
    max-inline-size: 100% !important;
    min-inline-size: 0;
    margin-inline: 0 !important;
  }

  .layout-content-capped .layout-page-content {
    flex: 1 1 auto;
    min-inline-size: 0;
    padding-block-start: 0.5rem;
    padding-block-end: 1rem;

    .page-content-container {
      box-sizing: border-box;
      inline-size: 100%;
      max-inline-size: 100%;
      min-inline-size: 0;
    }
  }

  .layout-entity-nav {
    box-sizing: border-box;
    inline-size: 100%;
    max-inline-size: 100%;
    min-inline-size: 0;
    // Match navbar / page horizontal inset so Recipes/Notes doesn't run to the screen edge
    padding-inline: variables.$layout-boxed-content-padding-inline;
  }

  .layout-navbar {
    z-index: variables.$layout-vertical-nav-layout-navbar-z-index;
    box-sizing: border-box;
    overflow-x: clip;

    .navbar-content-container {
      box-sizing: border-box;
      display: flex;
      align-items: center;
      inline-size: 100%;
      min-inline-size: 0;
      max-inline-size: 100%;
      block-size: variables.$layout-vertical-nav-navbar-height;

      // One slot root (e.g. `.d-flex`); default flex item shrink-to-content — breaks `VSpacer` / right alignment
      > * {
        flex: 1 1 auto;
        min-inline-size: 0;
        inline-size: 100%;
        max-inline-size: 100%;
      }
    }
  }

  @at-root {
    .layout-wrapper.layout-nav-type-vertical {
      .layout-navbar {
        @if variables.$layout-vertical-nav-navbar-is-contained {
          @include mixins.boxed-content(true);
        }

        // else
        @else {
          .navbar-content-container {
            @include mixins.boxed-content(true);
          }
        }
      }
    }
  }

  &.layout-navbar-sticky .layout-navbar {
    @extend %layout-navbar-sticky;
  }

  &.layout-navbar-hidden .layout-navbar {
    @extend %layout-navbar-hidden;
  }

  // 👉 Footer
  .layout-footer {
    @include mixins.boxed-content;
  }

  // 👉 Layout overlay
  .layout-overlay {
    position: fixed;
    z-index: variables.$layout-overlay-z-index;
    background-color: rgb(0 0 0 / 60%);
    cursor: pointer;
    inset: 0;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.25s ease-in-out;
    will-change: opacity;

    &.visible {
      opacity: 1;
      pointer-events: auto;
    }
  }

  // Adjust right column pl when vertical nav is collapsed
  &.layout-vertical-nav-collapsed .layout-content-wrapper {
    @media screen and (min-width: 1280px) {
      padding-inline-start: variables.$layout-vertical-nav-collapsed-width;
    }
  }

  // 👉 Content height fixed
  &.layout-content-height-fixed {
    .layout-content-wrapper {
      max-block-size: 100dvh;
    }

    .layout-page-content {
      display: flex;
      overflow: hidden;

      .page-content-container {
        inline-size: 100%;

        > :first-child {
          max-block-size: 100%;
          overflow-y: auto;
        }
      }
    }
  }
}
</style>
