import {chromium} from 'playwright-core'
import {mkdir, writeFile} from 'node:fs/promises'

const base = 'http://127.0.0.1:4199/shengjian-live2d/'
const mock = 'http://127.0.0.1:4198'
const screenshotDir = process.env.STATIC_SCREENSHOT_DIR || 'docs/screenshots'
const evidenceDir = process.env.STATIC_EVIDENCE_DIR || 'docs/evidence'
const testKey = 'qa-placeholder-key'
await mkdir(screenshotDir, {recursive:true})
await mkdir(evidenceDir, {recursive:true})
const browser = await chromium.launch({
  channel:'chrome',
  headless:true,
  args:['--autoplay-policy=no-user-gesture-required']
})
const result = {pages:{}, errors:[], requests:[]}
try {
  const context = await browser.newContext({viewport:{width:1440,height:1000}})
  const page = await context.newPage()
  page.on('pageerror', error => result.errors.push('pageerror: ' + error.message))
  page.on('console', msg => {
    if (msg.type() === 'error') result.errors.push('console: ' + msg.text())
  })
  page.on('request', request => {
    const url = request.url()
    if (url.startsWith(mock) || url.startsWith('http://127.0.0.1:4187') || url.includes('/models/') || url.includes('/lib/')) {
      result.requests.push({method:request.method(),url,hasKeyInUrl:url.includes(testKey)})
    }
  })

  await page.goto(base, {waitUntil:'domcontentloaded',timeout:60000})
  await page.waitForFunction(() => window.crossOriginIsolated, null, {timeout:30000})
  await page.waitForTimeout(1200)
  const home = await page.evaluate(() => ({
    isolated:window.crossOriginIsolated,
    title:document.title,
    reloadFlag:sessionStorage.getItem('shengjian-coi-reload'),
    backend:document.querySelector('#backend')?.value,
    backendOptions:[...document.querySelectorAll('#backend option')].map(o => o.value),
    avatarLink:document.querySelector('.avatar-link')?.getAttribute('href')
  }))
  result.pages.home = home
  await page.screenshot({path:`${screenshotDir}/static-home-desktop.png`,fullPage:false})

  await page.click('#settings')
  await page.click('#localTab')
  await page.selectOption('#backend','openai')
  await page.fill('#openaiBase',mock + '/v1')
  await page.fill('#openaiKey',testKey)
  await page.fill('#openaiModel','')
  const keyStorageWhileMemory = await page.evaluate(() => localStorage.getItem('shengjian-openai-config'))
  await page.click('#openaiFetch')
  await page.waitForFunction(() => /已从 \/models 拉取/.test(document.querySelector('#openaiStatus')?.textContent || ''), null, {timeout:15000})
  const openaiUi = await page.evaluate(placeholder => ({
    model:document.querySelector('#openaiModel').value,
    listed:[...document.querySelectorAll('#openaiModels option')].map(o => o.value),
    status:document.querySelector('#openaiStatus').textContent,
    keyInStored:localStorage.getItem('shengjian-openai-config')?.includes(placeholder) || false
  }), testKey)
  result.pages.openaiUi = {...openaiUi,keyStorageWhileMemory}
  await page.screenshot({path:`${screenshotDir}/static-openai-settings.png`,fullPage:false})
  await page.click('#exit')
  await page.fill('#prompt','How do I order coffee?')
  await page.click('#send')
  await page.waitForFunction(() => {
    const nodes = document.querySelectorAll('#messages article.assistant p')
    return [...nodes].some(node => /Now you try it/.test(node.textContent || ''))
  }, null, {timeout:45000})
  const rootAnswer = await page.locator('#messages article.assistant p').last().textContent()
  result.pages.homeAnswer = rootAnswer
  result.pages.homeNoThinking = !/内部推理/.test(await page.locator('#messages').textContent())
  await page.waitForFunction(() => document.querySelector('#stage')?.dataset.phase === 'speaking' || !document.querySelector('#action')?.hidden, null, {timeout:20000})
    .catch(error => result.errors.push('tts-state-wait: ' + error.message))
  await page.screenshot({path:`${screenshotDir}/static-home-answer.png`,fullPage:false})

  await page.goto(base + 'avatar/', {waitUntil:'domcontentloaded',timeout:60000})
  await page.waitForFunction(() => window.shengjianAvatar?.stage()?.loaded, null, {timeout:45000})
  await page.waitForTimeout(1000)
  const avatar = await page.evaluate(() => ({
    isolated:window.crossOriginIsolated,
    backend:document.querySelector('#backendSelect').value,
    backendOptions:[...document.querySelectorAll('#backendSelect option')].map(o => o.value),
    ttsOptions:[...document.querySelectorAll('#ttsBackend option')].map(o => o.value),
    asrOptions:[...document.querySelectorAll('#asrModel option')].map(o => o.value),
    modelOptions:[...document.querySelectorAll('#modelPick option')].map(o => o.value),
    stage:window.shengjianAvatar.stage()
  }))
  result.pages.avatar = avatar
  await page.screenshot({path:`${screenshotDir}/static-avatar-desktop.png`,fullPage:false})

  await page.fill('#openaiBase',mock + '/v1')
  await page.fill('#openaiKey',testKey)
  await page.fill('#openaiModel','mock-gpt')
  await page.fill('#prompt','Let\'s practice ordering coffee.')
  await page.click('#send')
  const samples = []
  let speakingShot = false
  for (let i = 0; i < 900; i++) {
    const snapshot = await page.evaluate(() => {
      const state = window.shengjianAvatar?.state?.()
      const stage = window.shengjianAvatar?.stage?.()
      return {state,stage,text:document.querySelector('#messages article.assistant:last-of-type p')?.textContent || ''}
    }).catch(() => null)
    if (snapshot?.stage) {
      samples.push({t:i * 100,phase:snapshot.stage.phase,open:snapshot.stage.mouth.open,energy:snapshot.stage.mouth.energy})
      if (!speakingShot && snapshot.stage.mouth.open > 0.04) {
        speakingShot = true
        await page.screenshot({path:`${screenshotDir}/static-avatar-speaking.png`})
      }
      if (/Nice try/.test(snapshot.text) && snapshot.stage.phase !== 'speaking' && samples.some(sample => sample.open > 0.02)) break
    }
    await page.waitForTimeout(100)
  }
  result.pages.avatarAnswer = await page.locator('#messages article.assistant p').last().textContent().catch(() => '')
  result.pages.mouth = {
    maxOpen:Math.max(0, ...samples.map(sample => sample.open)),
    maxEnergy:Math.max(0, ...samples.map(sample => sample.energy)),
    phases:[...new Set(samples.map(sample => sample.phase))],
    samples:samples.filter((sample, index) => index % 5 === 0).slice(0, 40)
  }
  await page.screenshot({path:`${screenshotDir}/static-avatar-answer.png`})

  await page.setViewportSize({width:390,height:844})
  await page.waitForTimeout(700)
  result.pages.portrait = await page.evaluate(() => ({
    viewport:[innerWidth,innerHeight],
    scrollWidth:document.documentElement.scrollWidth,
    canvas:document.querySelector('#avatarCanvas').getBoundingClientRect().toJSON()
  }))
  await page.screenshot({path:`${screenshotDir}/static-avatar-mobile-portrait.png`,fullPage:false})
  await page.setViewportSize({width:844,height:390})
  await page.waitForTimeout(700)
  result.pages.landscape = await page.evaluate(() => ({
    viewport:[innerWidth,innerHeight],
    scrollWidth:document.documentElement.scrollWidth,
    canvas:document.querySelector('#avatarCanvas').getBoundingClientRect().toJSON()
  }))
  await page.screenshot({path:`${screenshotDir}/static-avatar-mobile-landscape.png`,fullPage:false})

  const events = await fetch(mock + '/events').then(response => response.json())
  result.pages.mockEvents = events.filter(event => event.path === '/v1/models' || event.method === 'POST').slice(-24)
  result.pages.keyLeaked = result.requests.some(request => request.hasKeyInUrl) || result.errors.some(text => text.includes(testKey))
  await context.close()
} finally {
  await browser.close()
}
await writeFile(`${evidenceDir}/static-pages.result.json`, JSON.stringify(result, null, 2))
console.log(JSON.stringify(result, null, 2))
