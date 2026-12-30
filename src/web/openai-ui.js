export function setupOpenAIUi(session, {notice} = {}) {
  const $ = id => document.getElementById(id)
  const panel = $('openaiPanel')
  if (!panel) return null
  const base = $('openaiBase'), key = $('openaiKey'), model = $('openaiModel')
  const list = $('openaiModels'), save = $('openaiSaveKey'), clear = $('openaiClearKey')
  const fetchButton = $('openaiFetch'), status = $('openaiStatus')
  const sync = snap => {
    const current = snap || session.openaiState()
    if (document.activeElement !== base) base.value = current.baseUrl
    if (document.activeElement !== key) key.value = current.apiKey
    if (document.activeElement !== model) model.value = current.model
    save.checked = Boolean(current.saveKey)
    status.textContent = current.saveKey && current.hasKey
      ? 'API Key 已保存在本机浏览器 localStorage（仅此设备），可随时清除。'
      : current.hasKey
        ? 'API Key 仅保存在当前页面内存，刷新或关闭页面即清除。'
        : 'API Key 未填写（可留空，视接口要求）。'
  }
  const statusForKey = () => {
    const current = session.openaiState()
    status.textContent = current.hasKey
      ? current.saveKey
        ? 'API Key 已保存在本机浏览器 localStorage（仅此设备），可随时清除。'
        : 'API Key 仅保存在当前页面内存，刷新或关闭页面即清除。'
      : 'API Key 未填写（可留空，视接口要求）。'
  }
  base.oninput = () => {session.setOpenAIConfig({baseUrl:base.value})}
  key.oninput = () => {session.setOpenAIConfig({apiKey:key.value});statusForKey()}
  model.oninput = () => {session.setOpenAIConfig({model:model.value})}
  list.onchange = () => {
    if (!list.value) return
    model.value = list.value
    session.setOpenAIConfig({model:list.value})
  }
  save.onchange = () => sync(session.setOpenAIConfig({saveKey:save.checked}))
  clear.onclick = () => {
    const snap = session.clearOpenAIKey()
    key.value = ''
    sync(snap)
    notice?.('已清除本机保存的 API Key')
  }
  fetchButton.onclick = async () => {
    fetchButton.disabled = true
    status.textContent = '正在请求 /models…'
    try {
      const names = await session.fetchOpenAIModels()
      list.replaceChildren(...names.map(id => new Option(id,id)))
      list.hidden = !names.length
      if (!names.length) {
        status.textContent = '接口返回了空的模型列表，请手动填写模型名。'
        return
      }
      const currentModel = model.value.trim()
      if (!currentModel || !names.includes(currentModel)) {
        model.value = names[0]
        list.value = names[0]
        session.setOpenAIConfig({model:model.value})
      }
      const snap = session.openaiState()
      status.textContent = `已从 /models 拉取 ${names.length} 个模型，可在上方输入框选择或手填。` +
        (snap.hasKey ? '' : '（本次请求未带 API Key）')
    } catch (error) {
      status.textContent = `拉取模型失败：${error.message}（可直接手动填写模型名）`
    } finally {fetchButton.disabled = false}
  }
  sync()
  return {
    sync,
    show(visible) {panel.hidden = !visible}
  }
}
