/** 检查本机 Key 配置状态，只打印 set/unset，不打印任何凭证。 */
import { loadConfig, keysFilePath } from '../server/config.mjs'

const REQUIRED = {
  tushare: 'TUSHARE_TOKEN',
  cftc: 'CFTC_APP_TOKEN',
  'nasdaq-data-link': 'NASDAQ_DATA_LINK_API_KEY',
  coinglass: 'COINGLASS_API_KEY',
  epfr: 'EPFR_API_KEY',
  iif: 'IIF_API_KEY',
}

const config = loadConfig()
const keys = config.keys ?? {}
console.log(`keys file: ${keysFilePath()}`)
for (const [id, env] of Object.entries(REQUIRED)) {
  const set = !!keys[id]
  console.log(`${set ? 'OK  ' : 'MISS'} ${id.padEnd(18)} ${env}${set ? '（本机已配置）' : '（未配置）'}`)
}
const configured = Object.keys(REQUIRED).filter((id) => keys[id]).length
console.log(`\n${configured}/${Object.keys(REQUIRED).length} configured`)
