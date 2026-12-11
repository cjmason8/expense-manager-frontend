import type { App } from 'vue'
import type { InternalAxiosRequestConfig } from 'axios'
import axios from 'axios'

import { router } from '@/plugins/1.router/index'
import { useAuthStore } from '@/stores/authStore'
import { resolveApiBaseUrl } from '@/utils/resolveApiBaseUrl'

type RetryConfig = InternalAxiosRequestConfig & { _authRetry?: boolean }

function routeIsPublic(): boolean {
  return router.currentRoute.value.matched.some(r => Boolean(r.meta.public))
}

async function redirectToLogin() {
  if (routeIsPublic())
    return

  await router.replace({
    path: '/login',
    query: { redirect: router.currentRoute.value.fullPath },
  })
}

/**
 * Pin axios to the same API base as $api / useApi (relative on HTTPS pages).
 * Attaches Cognito access token as Bearer on every request.
 * On 401, refresh the Cognito session once and retry before logging out —
 * long photo uploads often outlive the access-token TTL.
 */
export default function (_: App) {
  axios.defaults.baseURL = resolveApiBaseUrl()

  axios.interceptors.request.use(config => {
    try {
      const auth = useAuthStore()
      if (auth.token) {
        config.headers = config.headers ?? {}
        config.headers.Authorization = `Bearer ${auth.token}`
      }
    }
    catch {
      /* Pinia not ready */
    }

    return config
  })

  axios.interceptors.response.use(
    r => r,
    async error => {
      if (!axios.isAxiosError(error) || error.response == null)
        return Promise.reject(error)

      const original = error.config as RetryConfig | undefined

      if (error.response.status === 401 && original && !original._authRetry) {
        original._authRetry = true
        try {
          const auth = useAuthStore()
          const refreshed = await auth.refreshSession()
          if (refreshed && auth.token) {
            original.headers = original.headers ?? {}
            original.headers.Authorization = `Bearer ${auth.token}`

            return axios.request(original)
          }
        }
        catch {
          /* fall through to logout */
        }

        try {
          const auth = useAuthStore()

          await auth.logout()
          await redirectToLogin()
        }
        catch {
          /* Pinia not ready — ignore */
        }
      }

      return Promise.reject(error)
    },
  )
}
