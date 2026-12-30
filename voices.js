export const builtinVoices = [
  {id:'mei',name:'Mei · 中文女声',transcript:'薄墙不可能长时间抵抗得住一次坚决的'},
  {id:'wei',name:'Wei · 中文男声',transcript:'原子如此微小,以至于这句话末尾的句号处可以'},
  {id:'hao',name:'Hao · 中文男声',transcript:'土耳其三面环海：西面是爱琴海，北面是黑海'},
  {id:'amelia',name:'Amelia · English female',language:'en',transcript:'It is part of the National Underground Railroad Network'},
  {id:'oscar',name:'Oscar · English male',language:'en',transcript:'Bitcoin mining can be done with graphics cards'}
]

function readVoices() {
  return new Promise((resolveBody,reject) => {
    const opening = indexedDB.open('shengjian-voices',1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('voices',{keyPath:'id'})
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const database = opening.result
      const transaction = database.transaction('voices','readonly')
      const request = transaction.objectStore('voices').getAll()
      transaction.oncomplete = () => {database.close();resolveBody(request.result || [])}
      transaction.onabort = () => {database.close();reject(transaction.error)}
    }
  })
}

export async function loadVoices() {
  let custom = []
  try {custom = await readVoices()} catch {}
  const list = [...builtinVoices, ...custom]
  let selectedId = 'mei'
  try {selectedId = localStorage.getItem('shengjian-voice') || 'mei'} catch {}
  if (!list.some(voice=>voice.id === selectedId)) selectedId = 'mei'
  return {list, selectedId}
}

export function saveVoice(id) {
  try {localStorage.setItem('shengjian-voice',id)} catch {}
}
