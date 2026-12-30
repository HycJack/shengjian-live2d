import {chromium} from 'playwright-core'
import {resolve} from 'node:path'
import {mkdir, writeFile} from 'node:fs/promises'

const screenshotDir = process.env.STATIC_SCREENSHOT_DIR || 'docs/screenshots'
const evidenceDir = process.env.STATIC_EVIDENCE_DIR || 'docs/evidence'
if (!process.env.MIXED_ASR_WAV) throw Error('请用 MIXED_ASR_WAV 指定一条含约 5 秒前导静音的 16 kHz 中英混说 WAV')
const audioFile = resolve(process.env.MIXED_ASR_WAV)
await mkdir(screenshotDir, {recursive:true})
await mkdir(evidenceDir, {recursive:true})
const browser = await chromium.launch({
  channel:'chrome',
  headless:true,
  args:[
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + audioFile
  ]
})
const result = {input:'我想练英语，I want to improve my speaking，怎么说更自然？',events:[],requests:[],errors:[]}
try {
  const context = await browser.newContext({viewport:{width:1200,height:900}})
  await context.grantPermissions(['microphone'], {origin:'http://127.0.0.1:4199'})
  const page = await context.newPage()
  page.on('pageerror', error => result.errors.push(error.message))
  page.on('console', msg => {if (msg.type() === 'error') result.errors.push(msg.text())})
  page.on('request', request => {
    const url = request.url()
    if (!url.startsWith('http://127.0.0.1:4199/') && !url.startsWith('http://127.0.0.1:4198/')) result.requests.push(url)
  })
  await page.goto('http://127.0.0.1:4199/shengjian-live2d/avatar/', {waitUntil:'domcontentloaded',timeout:60000})
  await page.waitForFunction(() => window.crossOriginIsolated && window.shengjianAvatar?.stage()?.loaded, null, {timeout:45000})
  await page.fill('#openaiBase','http://127.0.0.1:4198/v1')
  await page.fill('#openaiModel','mock-gpt')
  if (await page.getAttribute('#muteButton','aria-pressed') !== 'true') await page.click('#muteButton')
  const started = performance.now()
  await page.click('#start')
  let firstDraft = null, firstFinal = null, finalText = ''
  for (let i = 0; i < 600; i++) {
    const snap = await page.evaluate(() => ({
      mic:document.querySelector('#micState')?.textContent || '',
      draft:document.querySelector('#messages .user.live p')?.textContent || '',
      final:[...document.querySelectorAll('#messages article.user:not(.live) p')].map(node => node.textContent || '').join(' | '),
      notice:document.querySelector('#notice')?.textContent || '',
      isolated:window.crossOriginIsolated
    })).catch(() => null)
    if (snap) {
      if (!firstDraft && snap.draft) firstDraft = {ms:Math.round(performance.now()-started),text:snap.draft}
      if (!firstFinal && snap.final) {
        firstFinal = {ms:Math.round(performance.now()-started),text:snap.final}
        finalText = snap.final
        result.finalState = snap
        break
      }
      if (i % 20 === 0) result.events.push({ms:Math.round(performance.now()-started),mic:snap.mic,draft:snap.draft,final:snap.final})
    }
    await page.waitForTimeout(100)
  }
  await page.click('#start').catch(() => {})
  await page.waitForTimeout(700)
  await page.screenshot({path:`${screenshotDir}/static-asr-result.png`})
  result.firstDraft = firstDraft
  result.firstFinal = firstFinal
  result.finalText = finalText
  result.endedMic = await page.locator('#micState').textContent()
  result.modelRequests = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name).filter(url => url.includes('/models/') || url.includes('/lib/')))
  await context.close()
} finally {await browser.close()}
await writeFile(`${evidenceDir}/static-asr.result.json`, JSON.stringify(result, null, 2))
console.log(JSON.stringify(result, null, 2))
