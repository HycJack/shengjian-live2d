import http from 'node:http'

const port = Number(process.env.PORT || 4198)
const events = []

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8'
}

function answer(text) {
  if (/NO_REPLY|不要回复|别回复|just listen/i.test(text)) return null
  if (/coffee|咖啡/i.test(text)) return 'Nice try! A more natural way is: I would like a coffee, please. Now you try it!'
  if (/weather|天气/i.test(text)) return 'It is sunny today. What is the weather like where you live?'
  return 'Good job! That is a clear start. Can you tell me one more detail?'
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {res.writeHead(204, cors);return res.end()}
  const url = new URL(req.url, `http://127.0.0.1:${port}`)
  if (req.method === 'GET' && url.pathname === '/events') {
    res.writeHead(200, cors);return res.end(JSON.stringify(events))
  }
  if (req.method === 'GET' && url.pathname === '/v1/models') {
    events.push({method:'GET',path:'/v1/models',auth:Boolean(req.headers.authorization)})
    res.writeHead(200, cors);return res.end(JSON.stringify({object:'list',data:[{id:'mock-gpt',object:'model'},{id:'mock-tutor',object:'model'}]}))
  }
  if (req.method !== 'POST' || url.pathname !== '/v1/chat/completions') {
    res.writeHead(404, cors);return res.end(JSON.stringify({error:{message:'not found'}}))
  }
  let body = ''
  for await (const chunk of req) body += chunk
  let packet
  try {packet = JSON.parse(body)} catch {res.writeHead(400,cors);return res.end('bad json')}
  const last = packet.messages?.at(-1)?.content || ''
  events.push({method:'POST',model:packet.model,stream:Boolean(packet.stream),auth:Boolean(req.headers.authorization)})
  if (packet.model === 'error') {
    res.writeHead(500, cors);return res.end(JSON.stringify({error:{message:'mock upstream failure'}}))
  }
  if (!packet.stream) {
    const decision = answer(last)
    const content = packet.messages?.length === 2 && /SPEAK|NO_REPLY/.test(packet.messages?.[0]?.content || '')
      ? decision ? 'SPEAK' : 'NO_REPLY'
      : decision || ''
    res.writeHead(200, cors)
    return res.end(JSON.stringify({choices:[{message:{role:'assistant',content}}]}))
  }
  const reply = answer(last) || 'Okay.'
  if (url.searchParams.get('mode') === 'json') {
    res.writeHead(200, cors);return res.end(JSON.stringify({choices:[{message:{role:'assistant',content:reply}}]}))
  }
  res.writeHead(200, {...cors,'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache'})
  const send = value => res.write(value)
  let closed = false
  req.on('close', () => {closed = true})
  send(`data: ${JSON.stringify({choices:[{delta:{reasoning_content:'内部推理不应显示'}}]})}\n\n`)
  for (const char of reply) {
    if (closed) break
    const raw = Buffer.from(`data: ${JSON.stringify({choices:[{delta:{content:char}}]})}\n\n`, 'utf8')
    // Deliberately split the byte stream, including inside multibyte UTF-8 sequences.
    for (let offset = 0; offset < raw.length; offset += 17) {
      send(raw.subarray(offset, offset + 17))
      await new Promise(resolve => setTimeout(resolve, 3))
    }
    await new Promise(resolve => setTimeout(resolve, 12))
  }
  if (!closed) {
    send(`data: ${JSON.stringify({choices:[{delta:{},finish_reason:'stop'}]})}\n\n`)
    send('data: [DONE]\n\n')
  }
  res.end()
})

server.listen(port, '127.0.0.1', () => console.log(`mock-openai http://127.0.0.1:${port}/v1`))
