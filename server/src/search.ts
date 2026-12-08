export interface SearchSource {
  title: string
  url: string
  snippet: string
}

async function searchTavily(query: string, apiKey: string): Promise<SearchSource[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: 'basic',
      max_results: 5,
    }),
    signal: AbortSignal.timeout(7000),
  })

  if (!res.ok) return []
  const data = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>
  }

  return (data.results || [])
    .filter((r) => r.title && r.url && r.content)
    .slice(0, 5)
    .map((r) => ({
      title: String(r.title).trim(),
      url: String(r.url).trim(),
      snippet: String(r.content).trim().slice(0, 500),
    }))
}

async function searchWikipedia(query: string): Promise<SearchSource[]> {
  const url =
    'https://en.wikipedia.org/w/api.php?action=query&generator=search' +
    `&gsrsearch=${encodeURIComponent(query)}` +
    '&gsrlimit=4&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=480&format=json'

  const res = await fetch(url, {
    headers: { 'User-Agent': 'OmniBoardTutor/1.0 (educational whiteboard app)' },
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) return []

  const data = (await res.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          index?: number
          title?: string
          fullurl?: string
          extract?: string
        }
      >
    }
  }

  const pages = Object.values(data.query?.pages || {})
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    .filter((p) => p.title && p.fullurl && p.extract?.trim())

  return pages.slice(0, 4).map((p) => ({
    title: `${p.title} — Wikipedia`,
    url: String(p.fullurl),
    snippet: String(p.extract).trim().slice(0, 480),
  }))
}

async function searchDuckDuckGo(query: string): Promise<SearchSource[]> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
  const res = await fetch(url, {
    headers: { 'User-Agent': 'OmniBoardTutor/1.0' },
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) return []

  const data = (await res.json()) as {
    Heading?: string
    AbstractText?: string
    AbstractURL?: string
    AbstractSource?: string
    RelatedTopics?: Array<{
      Text?: string
      FirstURL?: string
    }>
  }

  const results: SearchSource[] = []
  if (data.AbstractText?.trim() && data.AbstractURL?.trim()) {
    results.push({
      title: data.Heading?.trim()
        ? `${data.Heading.trim()}${data.AbstractSource ? ` (${data.AbstractSource})` : ''}`
        : 'DuckDuckGo Summary',
      url: data.AbstractURL.trim(),
      snippet: data.AbstractText.trim().slice(0, 480),
    })
  }

  for (const topic of data.RelatedTopics || []) {
    if (results.length >= 3) break
    if (topic.Text?.trim() && topic.FirstURL?.trim()) {
      results.push({
        title: topic.Text.trim().slice(0, 70),
        url: topic.FirstURL.trim(),
        snippet: topic.Text.trim().slice(0, 400),
      })
    }
  }

  return results
}

export async function searchInternet(query: string): Promise<SearchSource[]> {
  const cleanQuery = query.trim()
  if (!cleanQuery) return []

  const tavilyKey = process.env.TAVILY_API_KEY?.trim()
  if (tavilyKey && tavilyKey !== 'your_tavily_api_key_here') {
    try {
      const tavilyResults = await searchTavily(cleanQuery, tavilyKey)
      if (tavilyResults.length > 0) {
        return tavilyResults
      }
    } catch (err) {
      console.warn('[OmniBoard Search] Tavily failed, falling back to Wikipedia/DDG:', err)
    }
  }

  const [wikiSettled, ddgSettled] = await Promise.allSettled([
    searchWikipedia(cleanQuery),
    searchDuckDuckGo(cleanQuery),
  ])

  const combined: SearchSource[] = [
    ...(ddgSettled.status === 'fulfilled' ? ddgSettled.value : []),
    ...(wikiSettled.status === 'fulfilled' ? wikiSettled.value : []),
  ]

  const seenUrls = new Set<string>()
  const deduped: SearchSource[] = []
  for (const item of combined) {
    if (!seenUrls.has(item.url)) {
      seenUrls.add(item.url)
      deduped.push(item)
    }
    if (deduped.length >= 5) break
  }

  return deduped
}
