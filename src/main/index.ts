import { runApplication } from './app/Bootstrap'

process.env.UV_THREADPOOL_SIZE ??= '1'

runApplication()
