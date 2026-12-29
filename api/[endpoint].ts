import { createApi, settings } from '../server/api.ts'

// Vercel terminates TLS and routes by Host. Never use a transient serverless
// filesystem for personal backups. Only the Node runtime can read provider keys.
const runtime = settings(process.env)
const api = createApi({
  ...runtime,
  cloud: runtime.cloud && 'blob' in runtime.cloud ? runtime.cloud : undefined,
  vercel: true,
  origin: undefined,
  sync: false,
  database: undefined,
})
export default api.handle
