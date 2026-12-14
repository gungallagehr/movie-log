import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import Logo from './Logo'
import './App.css'

type MovieRecord = {
  id: string
  title: string
  watchedAt: string
  rating: number
  review: string
  posterPath?: string
  releaseYear?: string
  tmdbId?: number
  topRank?: 1 | 2 | 3
}

type TmdbMovie = {
  id: number
  title: string
  poster_path: string | null
  release_date?: string
}

type SearchStatus = 'idle' | 'loading' | 'empty' | 'error'
type ModalMode = 'add' | 'edit'

type TmdbDetails = {
  id: number
  title: string
  original_title: string
  release_date: string
  overview: string
  runtime: number | null
  poster_path: string | null
  genres: Array<{ id: number; name: string }>
  credits?: {
    crew: Array<{ id: number; name: string; job: string }>
    cast: Array<{ id: number; name: string; character: string }>
  }
}

type TmdbMeta = {
  genres: Array<{ id: number; name: string }>
  directors: Array<{ id: number; name: string }>
}

type Recommendation = {
  id: number
  title: string
  poster_path: string | null
  release_date?: string
  reason: string
}

const STORAGE_KEY = 'movie-log.records'
const TMDB_META_CACHE_KEY = 'movie-log.tmdb-meta'
const TMDB_IMAGE = 'https://image.tmdb.org/t/p/w185'
const TMDB_DETAILS_CACHE = new Map<number, Promise<TmdbDetails>>()

function getToday() {
  const now = new Date()
  const offset = now.getTimezoneOffset() * 60_000
  return new Date(now.getTime() - offset).toISOString().slice(0, 10)
}

function formatKoreanDate(date: string) {
  if (!date) return ''
  const [year, month, day] = date.split('-')
  return `${year}년 ${Number(month)}월 ${Number(day)}일 감상`
}

function loadRecords(): MovieRecord[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return []
    const records = (JSON.parse(saved) as Partial<MovieRecord>[]).map((record) => {
      const rating = typeof record.rating === 'number'
        ? Math.min(5, Math.max(0.5, Math.round(record.rating * 2) / 2))
        : 0.5
      const topRank = record.topRank === 1 || record.topRank === 2 || record.topRank === 3
        ? record.topRank
        : undefined
      return { ...record, rating, topRank } as MovieRecord
    })
    const ranked = records
      .filter((record): record is MovieRecord & { topRank: 1 | 2 | 3 } => record.topRank !== undefined)
      .sort((a, b) => a.topRank - b.topRank)
      .filter((record, index, all) => all.findIndex((item) => item.topRank === record.topRank) === index)
    const normalized = records.map((record) => ({ ...record, topRank: undefined as 1 | 2 | 3 | undefined }))
    ranked.forEach((record, index) => {
      if (index >= 3) return
      const target = normalized.find((item) => item.id === record.id)
      if (target) target.topRank = (index + 1) as 1 | 2 | 3
    })
    return normalized
  } catch {
    return []
  }
}

function Stars({
  value,
  onChange,
  label,
}: {
  value: number | null
  onChange?: (rating: number) => void
  label: string
}) {
  const [hoverValue, setHoverValue] = useState<number | null>(null)
  const displayedValue = hoverValue ?? value

  const fill = (star: number) => {
    if (!displayedValue) return 0
    if (displayedValue >= star) return 100
    if (displayedValue >= star - 0.5) return 50
    return 0
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onChange) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const current = value ?? 0.5
    const next = event.key === 'ArrowRight'
      ? Math.min(5, current + 0.5)
      : Math.max(0.5, current - 0.5)
    onChange(next)
  }

  return (
    <div
      className={onChange ? 'stars rating-input' : 'stars'}
      role={onChange ? 'slider' : 'img'}
      aria-label={label}
      aria-valuemin={onChange ? 0.5 : undefined}
      aria-valuemax={onChange ? 5 : undefined}
      aria-valuenow={onChange ? (value ?? 0.5) : undefined}
      tabIndex={onChange ? 0 : undefined}
      onKeyDown={handleKeyDown}
      onMouseLeave={() => setHoverValue(null)}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          className="star"
          disabled={!onChange}
          aria-label={`${star - 0.5}점 또는 ${star}점`}
          onMouseMove={(event) => {
            if (!onChange) return
            const rect = event.currentTarget.getBoundingClientRect()
            setHoverValue(event.clientX - rect.left < rect.width / 2 ? star - 0.5 : star)
          }}
          onClick={(event) => {
            if (!onChange) return
            const rect = event.currentTarget.getBoundingClientRect()
            onChange(event.clientX - rect.left < rect.width / 2 ? star - 0.5 : star)
          }}
        >
          <span className="star-empty" aria-hidden="true">★</span>
          {fill(star) > 0 && (
            <span className="star-fill" style={{ width: `${fill(star)}%` }} aria-hidden="true">★</span>
          )}
        </button>
      ))}
      {onChange && (
        <span className="rating-number" aria-live="polite">
          {value ? `${value.toFixed(1).replace('.0', '')} / 5` : '- / 5'}
        </span>
      )}
    </div>
  )
}

function App() {
  const [records, setRecords] = useState<MovieRecord[]>(loadRecords)
  const [modalOpen, setModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState<ModalMode>('add')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [initialSnapshot, setInitialSnapshot] = useState('')

  const [title, setTitle] = useState('')
  const [watchedAt, setWatchedAt] = useState(getToday)
  const [rating, setRating] = useState<number | null>(null)
  const [review, setReview] = useState('')
  const [error, setError] = useState('')
  const [directMode, setDirectMode] = useState(false)

  const [searchResults, setSearchResults] = useState<TmdbMovie[]>([])
  const [searchStatus, setSearchStatus] = useState<SearchStatus>('idle')
  const [searchPage, setSearchPage] = useState(1)
  const [searchTotalPages, setSearchTotalPages] = useState(0)
  const [searchTotalResults, setSearchTotalResults] = useState(0)
  const [selectedMovie, setSelectedMovie] = useState<TmdbMovie | null>(null)
  const [selectedPosterPath, setSelectedPosterPath] = useState<string>()
  const [selectedReleaseYear, setSelectedReleaseYear] = useState<string>()
  const [resultsExpanded, setResultsExpanded] = useState(false)
  const [titleQuery, setTitleQuery] = useState('')
  const [sortBy, setSortBy] = useState<'recent' | 'rating' | 'title'>('recent')
  const [ratingFilter, setRatingFilter] = useState<'all' | '4' | '3'>('all')
  const [visibleCount, setVisibleCount] = useState(12)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailRecord, setDetailRecord] = useState<MovieRecord | null>(null)
  const [detailData, setDetailData] = useState<TmdbDetails | null>(null)
  const [detailStatus, setDetailStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [detailSearchResults, setDetailSearchResults] = useState<TmdbMovie[]>([])
  const [detailSearchStatus, setDetailSearchStatus] = useState<'idle' | 'loading' | 'empty' | 'error'>('idle')
  const [castExpanded, setCastExpanded] = useState(false)
  const [overviewExpanded, setOverviewExpanded] = useState(false)
  const [overviewNeedsToggle, setOverviewNeedsToggle] = useState(false)
  const [topReplacementOpen, setTopReplacementOpen] = useState(false)
  const [analysisOpen, setAnalysisOpen] = useState(false)
  const [metaById, setMetaById] = useState<Record<string, TmdbMeta>>(() => {
    try {
      return JSON.parse(localStorage.getItem(TMDB_META_CACHE_KEY) ?? '{}') as Record<string, TmdbMeta>
    } catch {
      return {}
    }
  })
  const [metaLoading, setMetaLoading] = useState({ done: 0, total: 0 })
  const [metaStatus, setMetaStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [recommendations, setRecommendations] = useState<Recommendation[]>([])
  const [recommendStatus, setRecommendStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  const modalRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const overviewRef = useRef<HTMLParagraphElement>(null)
  const analysisRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records))
  }, [records])

  useEffect(() => {
    localStorage.setItem(TMDB_META_CACHE_KEY, JSON.stringify(metaById))
  }, [metaById])

  useEffect(() => {
    if (!modalOpen) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.setTimeout(() => titleRef.current?.focus(), 0)

    const handleModalKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        requestClose()
        return
      }
      if (event.key !== 'Tab') return

      const focusable = modalRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])',
      )
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleModalKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleModalKeyDown)
    }
  }, [modalOpen])

  useEffect(() => {
    if (!detailOpen) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.setTimeout(() => detailRef.current?.focus(), 0)

    const handleDetailKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setDetailOpen(false)
        return
      }
      if (event.key !== 'Tab') return

      const focusable = detailRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [tabindex]:not([tabindex="-1"])',
      )
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleDetailKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleDetailKeyDown)
    }
  }, [detailOpen])

  useEffect(() => {
    if (!analysisOpen) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.setTimeout(() => analysisRef.current?.focus(), 0)

    const handleAnalysisKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setAnalysisOpen(false)
        return
      }
      if (event.key !== 'Tab') return

      const focusable = analysisRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [tabindex]:not([tabindex="-1"])',
      )
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleAnalysisKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleAnalysisKeyDown)
    }
  }, [analysisOpen])

  const resetForm = () => {
    setTitle('')
    setWatchedAt(getToday())
    setRating(null)
    setReview('')
    setError('')
    setDirectMode(false)
    setSearchResults([])
    setSearchStatus('idle')
    setSearchPage(1)
    setSearchTotalPages(0)
    setSearchTotalResults(0)
    setSelectedMovie(null)
    setSelectedPosterPath(undefined)
    setSelectedReleaseYear(undefined)
    setResultsExpanded(false)
  }

  const openAddModal = () => {
    resetForm()
    setModalMode('add')
    setEditingId(null)
    setInitialSnapshot(JSON.stringify({ title: '', watchedAt: getToday(), rating: null, review: '', directMode: false }))
    setModalOpen(true)
  }

  const openEditModal = (record: MovieRecord) => {
    setModalMode('edit')
    setEditingId(record.id)
    setTitle(record.title)
    setWatchedAt(record.watchedAt)
    setRating(record.rating)
    setReview(record.review)
    setError('')
    setDirectMode(!record.posterPath)
    setSelectedPosterPath(record.posterPath)
    setSelectedReleaseYear(record.releaseYear)
    setSelectedMovie(record.posterPath ? {
      id: record.tmdbId ?? -1,
      title: record.title,
      poster_path: record.posterPath,
      release_date: record.releaseYear,
    } : null)
    setSearchResults([])
    setSearchStatus('idle')
    setSearchPage(1)
    setSearchTotalPages(0)
    setSearchTotalResults(0)
    setResultsExpanded(false)
    setInitialSnapshot(JSON.stringify({
      title: record.title,
      watchedAt: record.watchedAt,
      rating: record.rating,
      review: record.review,
      directMode: !record.posterPath,
    }))
    setModalOpen(true)
  }

  const currentSnapshot = JSON.stringify({ title, watchedAt, rating, review, directMode })

  const requestClose = () => {
    if (currentSnapshot !== initialSnapshot && !window.confirm('작성 중인 내용이 사라집니다. 닫을까요?')) return
    setModalOpen(false)
  }

  const searchMovies = async (page = 1, append = false) => {
    const query = title.trim()
    if (!query) {
      setError('영화 제목을 입력한 뒤 포스터를 검색해 주세요.')
      return
    }

    const apiKey = import.meta.env.VITE_TMDB_KEY
    if (!apiKey) {
      setSearchStatus('error')
      if (!append) setSearchResults([])
      return
    }

    setSearchStatus('loading')
    if (!append) {
      setSearchResults([])
      setSearchPage(1)
      setSearchTotalPages(0)
      setSearchTotalResults(0)
      setSelectedMovie(null)
      setSelectedPosterPath(undefined)
      setSelectedReleaseYear(undefined)
      setResultsExpanded(true)
    }

    try {
      const response = await fetch(
        `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(query)}&language=ko-KR&page=${page}`,
      )
      if (!response.ok) throw new Error('TMDB request failed')
      const data = await response.json() as {
        results?: TmdbMovie[]
        total_pages?: number
        total_results?: number
      }
      const results = data.results ?? []
      setSearchPage(page)
      setSearchTotalPages(data.total_pages ?? 0)
      setSearchTotalResults(data.total_results ?? results.length)
      setSearchResults((current) => {
        if (!append) return results
        const ids = new Set(current.map((movie) => movie.id))
        return [...current, ...results.filter((movie) => !ids.has(movie.id))]
      })
      setSearchStatus(results.length || append ? 'idle' : 'empty')
    } catch {
      if (!append) setSearchResults([])
      setSearchStatus('error')
    }
  }

  const selectMovie = (movie: TmdbMovie) => {
    setTitle(movie.title)
    setSelectedMovie(movie)
    setSelectedPosterPath(movie.poster_path ?? undefined)
    setSelectedReleaseYear(movie.release_date?.slice(0, 4) || undefined)
    setDirectMode(false)
    setResultsExpanded(false)
    setError('')
  }

  const clearSelection = () => {
    setSelectedMovie(null)
    setSelectedPosterPath(undefined)
    setSelectedReleaseYear(undefined)
  }

  const fetchMovieDetails = async (tmdbId: number) => {
    const apiKey = import.meta.env.VITE_TMDB_KEY
    if (!apiKey) {
      setDetailStatus('error')
      return
    }

    setDetailStatus('loading')
    setDetailData(null)

    try {
      let request = TMDB_DETAILS_CACHE.get(tmdbId)
      if (!request) {
        request = (async () => {
          const response = await fetch(
            `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${encodeURIComponent(apiKey)}&language=ko-KR&append_to_response=credits`,
          )
          if (!response.ok) throw new Error('TMDB detail request failed')
          let data = await response.json() as TmdbDetails
          if (!data.overview?.trim()) {
            const englishResponse = await fetch(
              `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${encodeURIComponent(apiKey)}&language=en-US&append_to_response=credits`,
            )
            if (!englishResponse.ok) throw new Error('TMDB English detail request failed')
            data = await englishResponse.json() as TmdbDetails
          }
          return data
        })()
        TMDB_DETAILS_CACHE.set(tmdbId, request)
      }

      setDetailData(await request)
      setDetailStatus('ready')
    } catch {
      TMDB_DETAILS_CACHE.delete(tmdbId)
      setDetailStatus('error')
    }
  }

  const loadTasteMeta = async (retry = false) => {
    const linked = records.filter((record) => typeof record.tmdbId === 'number')
    const apiKey = import.meta.env.VITE_TMDB_KEY
    if (!linked.length) {
      setMetaLoading({ done: 0, total: 0 })
      setMetaStatus('ready')
      return metaById
    }
    if (!apiKey) {
      setMetaStatus('error')
      setMetaLoading({ done: 0, total: linked.length })
      return metaById
    }

    const uncached = linked.filter((record) => {
      if (retry) return typeof record.tmdbId === 'number'
      return typeof record.tmdbId === 'number' && !metaById[String(record.tmdbId)]
    })
    setMetaLoading({ done: linked.length - uncached.length, total: linked.length })
    setMetaStatus('loading')

    let done = linked.length - uncached.length
    let failed = false
    const nextMeta = { ...metaById }

    for (let index = 0; index < uncached.length; index += 5) {
      const batch = uncached.slice(index, index + 5)
      await Promise.all(batch.map(async (record) => {
        const tmdbId = record.tmdbId!
        try {
          let detailsPromise = TMDB_DETAILS_CACHE.get(tmdbId)
          if (!detailsPromise) {
            detailsPromise = (async () => {
              const response = await fetch(
                `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${encodeURIComponent(apiKey)}&language=ko-KR&append_to_response=credits`,
              )
              if (!response.ok) throw new Error('TMDB meta request failed')
              return await response.json() as TmdbDetails
            })()
            TMDB_DETAILS_CACHE.set(tmdbId, detailsPromise)
          }
          const details = await detailsPromise
          const meta: TmdbMeta = {
            genres: details.genres ?? [],
            directors: (details.credits?.crew ?? [])
              .filter((person) => person.job === 'Director')
              .map((person) => ({ id: person.id, name: person.name })),
          }
          nextMeta[String(tmdbId)] = meta
          setMetaById((current) => ({ ...current, [tmdbId]: meta }))
        } catch {
          failed = true
          TMDB_DETAILS_CACHE.delete(tmdbId)
        } finally {
          done += 1
          setMetaLoading({ done, total: linked.length })
        }
      }))
    }

    setMetaStatus(failed ? 'error' : 'ready')
    return nextMeta
  }

  useEffect(() => {
    if (!detailOpen || !detailData?.overview) {
      setOverviewNeedsToggle(false)
      return
    }
    const frame = window.requestAnimationFrame(() => {
      const element = overviewRef.current
      if (!element) return
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 20
      setOverviewNeedsToggle(element.scrollHeight > lineHeight * 3)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [detailOpen, detailData, overviewExpanded])

  const openDetail = (record: MovieRecord) => {
    setDetailRecord(record)
    setDetailData(null)
    setDetailSearchResults([])
    setDetailSearchStatus('idle')
    setCastExpanded(false)
    setOverviewExpanded(false)
    setTopReplacementOpen(false)
    setDetailOpen(true)
    if (record.tmdbId) void fetchMovieDetails(record.tmdbId)
  }

  const searchDetailConnection = async () => {
    if (!detailRecord?.title.trim()) return
    const apiKey = import.meta.env.VITE_TMDB_KEY
    if (!apiKey) {
      setDetailSearchStatus('error')
      return
    }

    setDetailSearchStatus('loading')
    setDetailSearchResults([])
    try {
      const response = await fetch(
        `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(detailRecord.title)}&language=ko-KR&page=1`,
      )
      if (!response.ok) throw new Error('TMDB search failed')
      const data = await response.json() as { results?: TmdbMovie[] }
      const results = (data.results ?? []).slice(0, 20)
      setDetailSearchResults(results)
      setDetailSearchStatus(results.length ? 'idle' : 'empty')
    } catch {
      setDetailSearchStatus('error')
    }
  }

  const connectDetailMovie = (movie: TmdbMovie) => {
    if (!detailRecord) return
    const releaseYear = movie.release_date?.slice(0, 4) || undefined
    setRecords((current) => current.map((record) =>
      record.id === detailRecord.id
        ? {
            ...record,
            tmdbId: movie.id,
            posterPath: movie.poster_path ?? record.posterPath,
            releaseYear: releaseYear ?? record.releaseYear,
          }
        : record,
    ))
    setDetailRecord((record) => record ? {
      ...record,
      tmdbId: movie.id,
      posterPath: movie.poster_path ?? record.posterPath,
      releaseYear: releaseYear ?? record.releaseYear,
    } : record)
    setDetailSearchResults([])
    setDetailSearchStatus('idle')
    void fetchMovieDetails(movie.id)
  }

  const enableDirectMode = () => {
    clearSelection()
    setDirectMode(true)
    setSearchResults([])
    setSearchStatus('idle')
    setResultsExpanded(false)
  }

  const submitRecord = (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) {
      setError('영화 제목을 입력해 주세요.')
      return
    }
    if (rating === null) {
      setError('별점을 선택해 주세요.')
      return
    }

    if (modalMode === 'edit' && editingId) {
      setRecords((current) => current.map((record) =>
        record.id === editingId
          ? {
              ...record,
              title: title.trim(),
              watchedAt,
              rating,
              review: review.trim(),
              posterPath: selectedPosterPath,
              releaseYear: selectedReleaseYear,
              tmdbId: selectedMovie && selectedMovie.id > 0
                ? selectedMovie.id
                : record.tmdbId,
            }
          : record,
      ))
    } else {
      setRecords((current) => [{
        id: crypto.randomUUID(),
        title: title.trim(),
        watchedAt,
        rating,
        review: review.trim(),
        posterPath: selectedPosterPath,
        releaseYear: selectedReleaseYear,
        tmdbId: selectedMovie && selectedMovie.id > 0 ? selectedMovie.id : undefined,
      }, ...current])
    }

    setModalOpen(false)
    resetForm()
  }

  const deleteRecord = (id: string) => {
    setRecords((current) => {
      const remaining = current.filter((record) => record.id !== id)
      const ranked = remaining
        .filter((record): record is MovieRecord & { topRank: 1 | 2 | 3 } => record.topRank !== undefined)
        .sort((a, b) => (a.topRank ?? 0) - (b.topRank ?? 0))
      const reranked = remaining.map((record) => ({ ...record, topRank: undefined as 1 | 2 | 3 | undefined }))
      ranked.forEach((record, index) => {
        const target = reranked.find((item) => item.id === record.id)
        if (target) target.topRank = (index + 1) as 1 | 2 | 3
      })
      return reranked
    })
  }

  const topRecords = useMemo(
    () => records
      .filter((record): record is MovieRecord & { topRank: 1 | 2 | 3 } => record.topRank !== undefined)
      .sort((a, b) => a.topRank - b.topRank),
    [records],
  )

  const addToTop = (record: MovieRecord) => {
    if (record.topRank !== undefined) {
      setRecords((current) => {
        const next = current.map((item) =>
          item.id === record.id ? { ...item, topRank: undefined } : item,
        )
        const rankedNext = next
          .filter((item): item is MovieRecord & { topRank: 1 | 2 | 3 } => item.topRank !== undefined)
          .sort((a, b) => a.topRank - b.topRank)
        const reranked = next.map((item) => ({ ...item, topRank: undefined as 1 | 2 | 3 | undefined }))
        rankedNext.forEach((item, index) => {
          const target = reranked.find((candidate) => candidate.id === item.id)
          if (target) target.topRank = (index + 1) as 1 | 2 | 3
        })
        return reranked
      })
      setDetailRecord((detail) => detail ? { ...detail, topRank: undefined } : detail)
      return
    }

    if (topRecords.length >= 3) {
      setTopReplacementOpen(true)
      return
    }

    const occupied = new Set(topRecords.map((item) => item.topRank))
    const rank = ([1, 2, 3] as const).find((value) => !occupied.has(value))!
    setRecords((current) => current.map((item) =>
      item.id === record.id ? { ...item, topRank: rank } : item,
    ))
    setDetailRecord((detail) => detail ? { ...detail, topRank: rank } : detail)
  }

  const replaceTopRecord = (oldRecord: MovieRecord) => {
    if (!detailRecord) return
    const oldRank = oldRecord.topRank
    if (!oldRank) return
    setRecords((current) => current.map((record) => {
      if (record.id === oldRecord.id) return { ...record, topRank: undefined }
      if (record.id === detailRecord.id) return { ...record, topRank: oldRank }
      return record
    }))
    setDetailRecord({ ...detailRecord, topRank: oldRank })
    setTopReplacementOpen(false)
  }

  const changeTopRank = (record: MovieRecord, rank: 1 | 2 | 3) => {
    setRecords((current) => {
      if (record.topRank === rank) return current
      const occupant = current.find((item) => item.topRank === rank)
      return current.map((item) => {
        if (item.id === record.id) return { ...item, topRank: rank }
        if (occupant && item.id === occupant.id) {
          return { ...item, topRank: record.topRank }
        }
        return item
      })
    })
    setDetailRecord((current) => current ? { ...current, topRank: rank } : current)
  }

  const canSubmit = modalMode === 'edit'
    ? Boolean(title.trim() && rating !== null)
    : Boolean(title.trim() && rating !== null && (directMode || selectedMovie))

  useEffect(() => {
    setVisibleCount(12)
  }, [titleQuery, sortBy, ratingFilter])

  const filteredRecords = useMemo(() => {
    const query = titleQuery.trim().toLocaleLowerCase('ko-KR')
    const filtered = records.filter((record) => {
      const matchesTitle = !query || record.title.toLocaleLowerCase('ko-KR').includes(query)
      const matchesRating =
        ratingFilter === 'all' ||
        (ratingFilter === '4' && record.rating >= 4) ||
        (ratingFilter === '3' && record.rating >= 3)
      return matchesTitle && matchesRating
    })

    return [...filtered].sort((a, b) => {
      if (sortBy === 'rating') return b.rating - a.rating || b.watchedAt.localeCompare(a.watchedAt)
      if (sortBy === 'title') return a.title.localeCompare(b.title, 'ko-KR')
      return b.watchedAt.localeCompare(a.watchedAt)
    })
  }, [records, titleQuery, sortBy, ratingFilter])

  const resetListFilters = () => {
    setTitleQuery('')
    setSortBy('recent')
    setRatingFilter('all')
    setVisibleCount(12)
  }

  const tasteStats = useMemo(() => {
    const averageRating = records.length
      ? records.reduce((sum, record) => sum + record.rating, 0) / records.length
      : 0

    const ratingDistribution = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((rating) => ({
      rating,
      count: records.filter((record) => record.rating === rating).length,
    }))

    const genreMap = new Map<number, { id: number; name: string; count: number; ratingSum: number }>()
    const directorMap = new Map<number, { id: number; name: string; count: number }>()
    records.forEach((record) => {
      if (!record.tmdbId) return
      const meta = metaById[String(record.tmdbId)]
      meta?.genres.forEach((genre) => {
        const current = genreMap.get(genre.id) ?? { ...genre, count: 0, ratingSum: 0 }
        current.count += 1
        current.ratingSum += record.rating
        genreMap.set(genre.id, current)
      })
      meta?.directors.forEach((director) => {
        const current = directorMap.get(director.id) ?? { ...director, count: 0 }
        current.count += 1
        directorMap.set(director.id, current)
      })
    })

    const genreStats = [...genreMap.values()]
      .map((genre) => ({ ...genre, average: genre.ratingSum / genre.count }))
      .sort((a, b) => b.count - a.count || b.average - a.average || a.name.localeCompare(b.name, 'ko-KR'))

    const qualifyingDirectors = [...directorMap.values()].filter((director) =>
      records.some((record) =>
        record.rating >= 4 &&
        record.tmdbId &&
        metaById[String(record.tmdbId)]?.directors.some((item) => item.id === director.id),
      ),
    )
    const directorStats = qualifyingDirectors
      .map((director) => {
        const count = records.filter((record) =>
          record.rating >= 4 &&
          record.tmdbId &&
          metaById[String(record.tmdbId)]?.directors.some((item) => item.id === director.id),
        ).length
        return { ...director, count }
      })
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko-KR'))

    const topGenre = genreStats.find((genre) => genre.count >= 2)
      ? [...genreStats]
          .filter((genre) => genre.count >= 2)
          .sort((a, b) => b.average - a.average || b.count - a.count)[0]
      : undefined

    const highRated = records.filter((record) => record.rating >= 4)
    const bestRecord = highRated.length
      ? [...highRated].sort((a, b) =>
          b.rating - a.rating ||
          b.watchedAt.localeCompare(a.watchedAt) ||
          a.title.localeCompare(b.title, 'ko-KR'),
        )[0]
      : [...records].sort((a, b) =>
          b.rating - a.rating ||
          b.watchedAt.localeCompare(a.watchedAt),
        )[0]

    const monthly: Array<{ key: string; label: string; count: number }> = []
    for (let offset = 5; offset >= 0; offset -= 1) {
      const date = new Date()
      date.setDate(1)
      date.setMonth(date.getMonth() - offset)
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      monthly.push({
        key,
        label: `${date.getMonth() + 1}월`,
        count: records.filter((record) => record.watchedAt.slice(0, 7) === key).length,
      })
    }

    return {
      averageRating,
      ratingDistribution,
      genreStats,
      directorStats,
      topGenre,
      bestRecord,
      monthly,
      unclassifiedCount: records.filter((record) => !record.tmdbId).length,
    }
  }, [records, metaById])

  const loadRecommendations = async (metaSnapshot: Record<string, TmdbMeta>) => {
    const apiKey = import.meta.env.VITE_TMDB_KEY
    if (!apiKey) {
      setRecommendStatus('error')
      return
    }

    setRecommendStatus('loading')
    setRecommendations([])

    const genreMap = new Map<number, { id: number; name: string; count: number; ratingSum: number }>()
    const directorMap = new Map<number, { id: number; name: string; count: number }>()
    records.forEach((record) => {
      if (!record.tmdbId) return
      const meta = metaSnapshot[String(record.tmdbId)]
      meta?.genres.forEach((genre) => {
        const current = genreMap.get(genre.id) ?? { ...genre, count: 0, ratingSum: 0 }
        current.count += 1
        current.ratingSum += record.rating
        genreMap.set(genre.id, current)
      })
      if (record.rating >= 4) {
        meta?.directors.forEach((director) => {
          const current = directorMap.get(director.id) ?? { ...director, count: 0 }
          current.count += 1
          directorMap.set(director.id, current)
        })
      }
    })

    const topGenre = [...genreMap.values()]
      .filter((genre) => genre.count >= 2)
      .sort((a, b) => (b.ratingSum / b.count) - (a.ratingSum / a.count) || b.count - a.count)[0]
    const topDirector = [...directorMap.values()].sort((a, b) => b.count - a.count)[0]
    const recordedIds = new Set(records.map((record) => record.tmdbId).filter((id): id is number => typeof id === 'number'))
    const next: Recommendation[] = []

    try {
      if (topGenre) {
        const genreResponse = await fetch(
          `https://api.themoviedb.org/3/discover/movie?api_key=${encodeURIComponent(apiKey)}&language=ko-KR&with_genres=${topGenre.id}&sort_by=vote_average.desc&vote_count.gte=500`,
        )
        if (!genreResponse.ok) throw new Error('genre recommendation failed')
        const genreData = await genreResponse.json() as { results?: Array<{ id: number; title: string; poster_path: string | null; release_date?: string }> }
        for (const movie of (genreData.results ?? [])) {
          if (!recordedIds.has(movie.id) && !next.some((item) => item.id === movie.id) && next.length < 2) {
            next.push({
              id: movie.id,
              title: movie.title,
              poster_path: movie.poster_path,
              release_date: movie.release_date,
              reason: `${topGenre.name} 장르 평점 상위`,
            })
          }
        }
      }

      if (topDirector) {
        const directorResponse = await fetch(
          `https://api.themoviedb.org/3/discover/movie?api_key=${encodeURIComponent(apiKey)}&language=ko-KR&with_crew=${topDirector.id}&sort_by=vote_average.desc&vote_count.gte=200`,
        )
        if (!directorResponse.ok) throw new Error('director recommendation failed')
        const directorData = await directorResponse.json() as { results?: Array<{ id: number; title: string; poster_path: string | null; release_date?: string }> }
        for (const movie of (directorData.results ?? [])) {
          if (!recordedIds.has(movie.id) && !next.some((item) => item.id === movie.id)) {
            next.push({
              id: movie.id,
              title: movie.title,
              poster_path: movie.poster_path,
              release_date: movie.release_date,
              reason: `${topDirector.name} 감독 작품`,
            })
            break
          }
        }
      }

      if (next.length < 3 && topGenre) {
        const extraResponse = await fetch(
          `https://api.themoviedb.org/3/discover/movie?api_key=${encodeURIComponent(apiKey)}&language=ko-KR&with_genres=${topGenre.id}&sort_by=vote_average.desc&vote_count.gte=500`,
        )
        if (!extraResponse.ok) throw new Error('genre recommendation failed')
        const extraData = await extraResponse.json() as { results?: Array<{ id: number; title: string; poster_path: string | null; release_date?: string }> }
        for (const movie of (extraData.results ?? [])) {
          if (!recordedIds.has(movie.id) && !next.some((item) => item.id === movie.id)) {
            next.push({
              id: movie.id,
              title: movie.title,
              poster_path: movie.poster_path,
              release_date: movie.release_date,
              reason: `${topGenre.name} 장르 평점 상위`,
            })
          }
          if (next.length >= 3) break
        }
      }

      setRecommendations(next)
      setRecommendStatus(next.length ? 'ready' : 'error')
    } catch {
      setRecommendations([])
      setRecommendStatus('error')
    }
  }

  const openAnalysis = async () => {
    setAnalysisOpen(true)
    setRecommendStatus('idle')
    const metaSnapshot = await loadTasteMeta()
    await loadRecommendations(metaSnapshot)
  }

  const openRecommendationRecord = (movie: Recommendation) => {
    resetForm()
    setModalMode('add')
    setEditingId(null)
    setTitle(movie.title)
    setSelectedMovie({
      id: movie.id,
      title: movie.title,
      poster_path: movie.poster_path,
      release_date: movie.release_date,
    })
    setSelectedPosterPath(movie.poster_path ?? undefined)
    setSelectedReleaseYear(movie.release_date?.slice(0, 4) || undefined)
    setInitialSnapshot(JSON.stringify({
      title: movie.title,
      watchedAt: getToday(),
      rating: null,
      review: '',
      directMode: false,
    }))
    setAnalysisOpen(false)
    setModalOpen(true)
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <Logo size={56} />
          <div>
            <p className="eyebrow">MY CINEMA JOURNAL</p>
            <h1>나의 영화 기록</h1>
          </div>
        </div>
        <div className="header-actions">
          {records.length > 0 && (
            <button type="button" className="analysis-button" onClick={() => void openAnalysis()}>
              취향 분석
            </button>
          )}
          <button
            type="button"
            className={records.length > 0 ? 'new-record-button' : 'new-record-button header-button-hidden'}
            onClick={openAddModal}
            tabIndex={records.length > 0 ? 0 : -1}
          >
            <span aria-hidden="true">+</span> 새 기록
          </button>
        </div>
      </header>

      {topRecords.length > 0 && (
        <section className="top-section" aria-labelledby="top-title">
          <div className="top-heading">
            <h2 id="top-title">
              <span className="top-title-crown" aria-hidden="true">♛</span>
              <span>나의 인생 영화 TOP <span className="top-title-number">3</span></span>
            </h2>
          </div>
          <div className="top-grid">
            {[1, 2, 3].map((rank) => {
              const record = topRecords.find((item) => item.topRank === rank)
              if (!record) {
                return (
                  <div className="top-slot top-slot-empty" key={rank}>
                    <span className="top-rank">{rank}</span>
                    <p>상세 팝업에서 지정해 보세요</p>
                  </div>
                )
              }
              return (
                <article
                  className={rank === 1 ? 'top-slot top-slot-first' : 'top-slot'}
                  key={record.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openDetail(record)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      openDetail(record)
                    }
                  }}
                >
                  <span className="top-rank">{rank}</span>
                  {record.posterPath ? (
                    <img src={`${TMDB_IMAGE}${record.posterPath}`} alt={`${record.title} 포스터`} />
                  ) : (
                    <div className="top-poster-placeholder" aria-label="포스터 없음">🎬</div>
                  )}
                  <div className="top-slot-info">
                    <h3 title={record.title}>{record.title}</h3>
                    <Stars value={record.rating} label={`${record.rating}점`} />
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      )}

      <section className="records-section" aria-labelledby="records-title">
        <div className="records-heading">
          <h2 id="records-title">감상 목록</h2>
          <span className="record-count">
            전체 {records.length}편 중 {filteredRecords.length}편 표시
          </span>
        </div>

        {records.length === 0 ? (
          <div className="empty-state">
            <div className="empty-reel" aria-hidden="true">●</div>
            <p>아직 기록이 없어요</p>
            <span>첫 영화를 기록해 보세요.</span>
            <button type="button" className="empty-new-button" onClick={openAddModal}>
              <span aria-hidden="true">+</span> 새 기록
            </button>
          </div>
        ) : (
          <>
            <div className="list-toolbar" aria-label="목록 탐색 도구">
              <input
                className="list-search"
                type="search"
                value={titleQuery}
                onChange={(event) => setTitleQuery(event.target.value)}
                placeholder="제목 검색"
                aria-label="제목 검색"
              />
              <select
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value as 'recent' | 'rating' | 'title')}
                aria-label="정렬"
              >
                <option value="recent">최근 감상순</option>
                <option value="rating">별점 높은순</option>
                <option value="title">제목순</option>
              </select>
              <select
                value={ratingFilter}
                onChange={(event) => setRatingFilter(event.target.value as 'all' | '4' | '3')}
                aria-label="별점 필터"
              >
                <option value="all">전체 별점</option>
                <option value="4">4점 이상</option>
                <option value="3">3점 이상</option>
              </select>
            </div>

            {filteredRecords.length === 0 ? (
              <div className="empty-state filtered-empty">
                <p>조건에 맞는 기록이 없어요</p>
                <button type="button" className="reset-filter-button" onClick={resetListFilters}>
                  필터 초기화
                </button>
              </div>
            ) : (
              <>
                <div className="record-list">
                  {filteredRecords.slice(0, visibleCount).map((record) => (
                    <article
                      className="record-card"
                      key={record.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => openDetail(record)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          openDetail(record)
                        }
                      }}
                    >
                      <div className="card-accent" />
                      {record.posterPath ? (
                        <img className="card-poster" src={`${TMDB_IMAGE}${record.posterPath}`} alt={`${record.title} 포스터`} />
                      ) : (
                        <div className="card-poster card-poster-placeholder" aria-label="포스터 없음">
                          <span aria-hidden="true">🎬</span>
                        </div>
                      )}
                      <div className="card-main">
                        <div className="card-meta">
                          <span>{record.watchedAt}</span>
                          {record.releaseYear && <span className="release-year">{record.releaseYear} 개봉</span>}
                          <Stars value={record.rating} label={`${record.rating}점`} />
                          {record.topRank && (
                            <span
                              className="top-badge"
                              data-mobile-label={`🏆${record.topRank}`}
                            >
                              🏆 {record.topRank}위
                            </span>
                          )}
                        </div>
                        <div className="card-title-row">
                          <h3 title={record.title}>{record.title}</h3>
                        </div>
                        {record.review && <p className="card-review">“{record.review}”</p>}
                      </div>
                      <div className="card-actions">
                        <button type="button" onClick={(event) => {
                          event.stopPropagation()
                          openEditModal(record)
                        }}>수정</button>
                        <button type="button" className="delete-button" onClick={(event) => {
                          event.stopPropagation()
                          deleteRecord(record.id)
                        }}>삭제</button>
                      </div>
                    </article>
                  ))}
                </div>
                {visibleCount < filteredRecords.length && (
                  <button
                    type="button"
                    className="load-more-records"
                    onClick={() => setVisibleCount((count) => count + 12)}
                  >
                    더 보기
                  </button>
                )}
              </>
            )}
          </>
        )}
      </section>

      <footer className="tmdb-footer">
        This product uses the TMDB API but is not endorsed or certified by TMDB.
      </footer>

      {analysisOpen && (
        <div
          className="modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAnalysisOpen(false)
          }}
        >
          <div
            className="analysis-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="analysis-title"
            ref={analysisRef}
            tabIndex={-1}
          >
            <div className="analysis-header">
              <div>
                <p className="analysis-disclaimer">이 분석은 AI가 아니라 내 기록으로 계산한 통계예요</p>
                <h2 id="analysis-title">취향 분석</h2>
              </div>
              <button type="button" className="modal-close" onClick={() => setAnalysisOpen(false)} aria-label="닫기">×</button>
            </div>

            {records.length < 3 && (
              <p className="analysis-minimum">기록이 3편 이상 쌓이면 분석이 정확해져요</p>
            )}

            {metaStatus === 'loading' && (
              <p className="analysis-loading">
                장르 정보 불러오는 중 {metaLoading.done}/{metaLoading.total}
              </p>
            )}
            {(metaStatus === 'error') && (
              <button type="button" className="analysis-retry" onClick={() => void openAnalysis()}>
                다시 시도
              </button>
            )}

            {tasteStats.unclassifiedCount > 0 && (
              <p className="unclassified-count">장르 미분류 {tasteStats.unclassifiedCount}편</p>
            )}

            <div className="analysis-grid">
              <section className="analysis-card" aria-labelledby="taste-summary-title">
                <h3 id="taste-summary-title">내 영화 성향 요약</h3>
                <div className="average-rating">
                  <span>평균 종합 별점</span>
                  <strong>{tasteStats.averageRating.toFixed(1)} / 5</strong>
                </div>

                <div className="distribution">
                  <h4>별점 분포</h4>
                  {tasteStats.ratingDistribution.map((item) => {
                    const maxCount = Math.max(1, ...tasteStats.ratingDistribution.map((entry) => entry.count))
                    return (
                      <div className="distribution-row" key={item.rating}>
                        <span>{item.rating.toFixed(1)}</span>
                        <div className="distribution-track">
                          <div
                            className="distribution-bar"
                            style={{ width: `${(item.count / maxCount) * 100}%` }}
                          />
                        </div>
                        <b>{item.count}</b>
                      </div>
                    )
                  })}
                </div>

                <div className="genre-top">
                  <h4>최다 감상 장르 TOP 3</h4>
                  {tasteStats.genreStats.length ? tasteStats.genreStats.slice(0, 3).map((genre) => {
                    const maxCount = Math.max(1, ...tasteStats.genreStats.map((item) => item.count))
                    return (
                      <div className="genre-row" key={genre.id}>
                        <div><span>{genre.name}</span><b>{genre.count}편</b></div>
                        <div className="genre-track">
                          <div style={{ width: `${(genre.count / maxCount) * 100}%` }} />
                        </div>
                      </div>
                    )
                  }) : <p>연결된 장르 정보가 아직 없어요.</p>}
                </div>

                <div className="monthly-section">
                  <h4>최근 6개월 감상</h4>
                  <div className="monthly-bars">
                    {tasteStats.monthly.map((month) => {
                      const maxCount = Math.max(1, ...tasteStats.monthly.map((item) => item.count))
                      return (
                        <div className="monthly-column" key={month.key}>
                          <span>{month.count}</span>
                          <div className="monthly-track">
                            <div style={{ height: `${(month.count / maxCount) * 100}%` }} />
                          </div>
                          <small>{month.label}</small>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </section>

              <section className="analysis-card" aria-labelledby="director-title">
                <h3 id="director-title">선호 감독 &amp; 인생작</h3>
                <div className="director-list">
                  {tasteStats.directorStats.length ? tasteStats.directorStats.map((director) => (
                    <div className={director.count >= 2 ? 'director-row emphasized' : 'director-row'} key={director.id}>
                      <span>{director.name}</span>
                      <b>{director.count}편</b>
                    </div>
                  )) : <p>4.0점 이상 영화를 기록하면 감독을 분석해요.</p>}
                </div>

                {tasteStats.bestRecord ? (
                  <button
                    type="button"
                    className="best-record"
                    onClick={() => {
                      setAnalysisOpen(false)
                      openDetail(tasteStats.bestRecord!)
                    }}
                  >
                    {tasteStats.bestRecord.posterPath ? (
                      <img src={`${TMDB_IMAGE}${tasteStats.bestRecord.posterPath}`} alt="" />
                    ) : (
                      <span className="best-record-placeholder" aria-hidden="true">🎬</span>
                    )}
                    <span className="best-record-info">
                      <small>최고 평점 작품</small>
                      <strong>{tasteStats.bestRecord.title}</strong>
                      <b>{tasteStats.bestRecord.rating.toFixed(1)} / 5</b>
                      {tasteStats.bestRecord.review && <em>“{tasteStats.bestRecord.review}”</em>}
                    </span>
                  </button>
                ) : (
                  <p className="analysis-empty">4.0점 이상 영화를 기록하면 보여드려요</p>
                )}
              </section>

              <section className="analysis-card" aria-labelledby="recommend-title">
                <h3 id="recommend-title">맞춤 추천 가이드</h3>
                {tasteStats.topGenre ? (
                  <div className="recommend-keyword">
                    <strong>{tasteStats.topGenre.name} 영화</strong>
                    <span>평균 {tasteStats.topGenre.average.toFixed(1)}점 · {tasteStats.topGenre.count}편 기록</span>
                    <small>추천 탐색 키워드</small>
                  </div>
                ) : (
                  <p>2편 이상 기록한 장르가 있으면 추천 키워드를 만들어요.</p>
                )}

                {recommendStatus === 'loading' && <p className="recommend-loading">추천을 불러오는 중이에요...</p>}
                {recommendStatus === 'error' && (
                  <div className="recommend-error">
                    <p>추천을 불러오지 못했어요</p>
                    <button type="button" onClick={() => void openAnalysis()}>다시 시도</button>
                  </div>
                )}
                {recommendStatus === 'ready' && recommendations.length === 0 && (
                  <p className="recommend-loading">추천 결과가 없어요</p>
                )}
                {recommendations.length > 0 && (
                  <div className="recommend-list">
                    {recommendations.map((movie) => (
                      <article className="recommend-card" key={movie.id}>
                        {movie.poster_path ? (
                          <img src={`${TMDB_IMAGE}${movie.poster_path}`} alt="" />
                        ) : (
                          <span className="recommend-placeholder" aria-hidden="true">🎬</span>
                        )}
                        <div>
                          <strong>{movie.title}</strong>
                          <small>{movie.reason}</small>
                          <button type="button" onClick={() => openRecommendationRecord(movie)}>기록하러 가기</button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="modal-overlay" onMouseDown={(event) => {
          if (event.target === event.currentTarget) requestClose()
        }}>
          <div
            className="record-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            ref={modalRef}
          >
            <div className="modal-header">
              <div>
                <h2 id="modal-title">{modalMode === 'add' ? '새 감상 기록' : '기록 수정'}</h2>
              </div>
              <button type="button" className="modal-close" onClick={requestClose} aria-label="닫기">×</button>
            </div>

            <form onSubmit={submitRecord} className="entry-form modal-form">
              <div className="field field-title">
                <label htmlFor="title">영화 제목</label>
                <div className="title-search-row">
                  <input
                    ref={titleRef}
                    id="title"
                    value={title}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                        event.preventDefault()
                        if (title.trim()) void searchMovies(1, false)
                      }
                    }}
                    onChange={(event) => {
                      setTitle(event.target.value)
                      if (error) setError('')
                    }}
                    placeholder="예: 어쩌다 발견한 하루"
                  />
                  <button
                    type="button"
                    className="poster-search-button"
                    onClick={() => void searchMovies(1, false)}
                    disabled={searchStatus === 'loading'}
                  >
                    {searchStatus === 'loading' ? '검색 중...' : '포스터 검색'}
                  </button>
                </div>
                <button type="button" className="direct-link" onClick={enableDirectMode}>
                  직접 입력하기
                </button>
              </div>

              {selectedMovie && (
                <div className="selected-preview-row">
                  <div className="selected-preview">
                    {selectedMovie.poster_path ? (
                      <img src={`${TMDB_IMAGE}${selectedMovie.poster_path}`} alt="" />
                    ) : (
                      <span className="preview-placeholder" aria-hidden="true">🎬</span>
                    )}
                    <div className="selected-preview-text">
                      <span className="selected-badge">선택됨</span>
                      <strong>{selectedMovie.title}</strong>
                      <small>{selectedMovie.release_date?.slice(0, 4) || '연도 없음'}</small>
                      {title.trim() !== selectedMovie.title && <em>제목을 수정했어요</em>}
                    </div>
                  </div>
                  <div className="preview-actions">
                    <button type="button" onClick={() => setResultsExpanded(true)} disabled={!searchResults.length}>
                      다시 고르기
                    </button>
                    <button type="button" className="clear-selection-button" onClick={clearSelection} aria-label="선택 해제">×</button>
                  </div>
                </div>
              )}

              {resultsExpanded && (
                <div className="tmdb-search-row" aria-live="polite">
                  {searchStatus === 'loading' && <p className="search-message">포스터를 불러오는 중입니다...</p>}
                  {searchStatus === 'empty' && <p className="search-message">검색 결과가 없습니다.</p>}
                  {searchStatus === 'error' && <p className="search-message search-error">검색 요청에 실패했습니다.</p>}
                  {searchResults.length > 0 && (
                    <>
                      <p className="search-count">검색 결과 {searchTotalResults || searchResults.length}건</p>
                      <div className="tmdb-results" aria-label="포스터 검색 결과">
                        {searchResults.map((movie) => (
                          <button
                            type="button"
                            className={selectedMovie?.id === movie.id ? 'tmdb-result selected-result' : 'tmdb-result'}
                            key={movie.id}
                            onClick={() => selectMovie(movie)}
                          >
                            {movie.poster_path ? (
                              <img src={`${TMDB_IMAGE}${movie.poster_path}`} alt="" />
                            ) : (
                              <span className="poster-placeholder" aria-hidden="true">🎬</span>
                            )}
                            <span className="tmdb-result-text">
                              <strong>{movie.title}</strong>
                              <small>{movie.release_date?.slice(0, 4) || '연도 없음'}</small>
                            </span>
                          </button>
                        ))}
                      </div>
                      {searchPage < searchTotalPages && (
                        <button type="button" className="load-more-button" onClick={() => void searchMovies(searchPage + 1, true)}>
                          더 보기
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}

              <div className="field">
                <label htmlFor="watchedAt">감상일</label>
                <input id="watchedAt" type="date" value={watchedAt} onChange={(event) => setWatchedAt(event.target.value)} />
              </div>

              <div className="field rating-field">
                <label>별점</label>
                <Stars value={rating} onChange={setRating} label="별점 선택" />
                {rating === null && <p className="field-hint">별점을 선택해 주세요.</p>}
              </div>

              <div className="field field-review">
                <label htmlFor="review">한줄평</label>
                <input id="review" value={review} onChange={(event) => setReview(event.target.value)} placeholder="이 영화가 남긴 마음" />
              </div>

              {modalMode === 'add' && !directMode && !selectedMovie && (
                <p className="submit-hint">먼저 영화를 검색해서 선택해 주세요</p>
              )}
              {error && <p className="form-error modal-error">{error}</p>}

              <button className="add-button" type="submit" disabled={!canSubmit}>
                <span aria-hidden="true">+</span> {modalMode === 'add' ? '기록 추가' : '변경 저장'}
              </button>
            </form>
          </div>
        </div>
      )}

      {detailOpen && detailRecord && (
        <div
          className="modal-overlay detail-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetailOpen(false)
          }}
        >
          <div
            className="detail-popup"
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-title"
            ref={detailRef}
            tabIndex={-1}
          >
            <button
              type="button"
              className="modal-close detail-close"
              onClick={() => setDetailOpen(false)}
              aria-label="닫기"
            >
              ×
            </button>

            <section className="detail-tmdb-block" aria-label="TMDB 영화 정보">
              {!detailRecord.tmdbId ? (
                <div className="detail-unlinked">
                  <p>상세 정보가 연결되지 않았어요</p>
                  <button type="button" onClick={() => void searchDetailConnection()}>
                    TMDB에서 찾아 연결하기
                  </button>
                  {detailSearchStatus === 'loading' && <p className="detail-message">검색 중...</p>}
                  {detailSearchStatus === 'empty' && <p className="detail-message">검색 결과가 없습니다.</p>}
                  {detailSearchStatus === 'error' && <p className="detail-message">검색 요청에 실패했습니다.</p>}
                  {detailSearchResults.length > 0 && (
                    <div className="detail-connect-results">
                      {detailSearchResults.map((movie) => (
                        <button type="button" key={movie.id} onClick={() => connectDetailMovie(movie)}>
                          {movie.poster_path ? (
                            <img src={`${TMDB_IMAGE}${movie.poster_path}`} alt="" />
                          ) : (
                            <span className="detail-connect-placeholder" aria-hidden="true">🎬</span>
                          )}
                          <span>
                            <strong>{movie.title}</strong>
                            <small>{movie.release_date?.slice(0, 4) || '연도 없음'}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : detailStatus === 'loading' ? (
                <div className="detail-loading">
                  <div className="detail-skeleton poster-skeleton" />
                  <div className="detail-skeleton-copy">
                    <div className="detail-skeleton wide" />
                    <div className="detail-skeleton" />
                    <p>불러오는 중...</p>
                  </div>
                </div>
              ) : detailStatus === 'error' ? (
                <div className="detail-error">
                  <p>상세 정보를 불러오지 못했어요</p>
                  <button type="button" onClick={() => {
                    if (detailRecord.tmdbId) {
                      TMDB_DETAILS_CACHE.delete(detailRecord.tmdbId)
                      void fetchMovieDetails(detailRecord.tmdbId)
                    }
                  }}>
                    다시 시도
                  </button>
                </div>
              ) : detailData ? (
                <div className="detail-layout">
                  {detailData.poster_path ? (
                    <img
                      className="detail-poster"
                      src={`${TMDB_IMAGE}${detailData.poster_path}`}
                      alt={`${detailData.title} 포스터`}
                    />
                  ) : (
                    <div className="detail-poster detail-poster-placeholder" aria-label="포스터 없음">🎬</div>
                  )}
                  <div className="detail-tmdb-info">
                    <h2 id="detail-title">{detailData.title}</h2>
                    {detailData.original_title &&
                      detailData.original_title !== detailData.title && (
                        <p className="original-title">{detailData.original_title}</p>
                      )}
                    <div className="detail-facts">
                      {detailData.release_date && <span>{detailData.release_date}</span>}
                      {detailData.runtime != null && (
                        <span>
                          {Math.floor(detailData.runtime / 60) > 0
                            ? `${Math.floor(detailData.runtime / 60)}시간 ${detailData.runtime % 60}분`.replace(' 0분', '')
                            : `${detailData.runtime}분`}
                        </span>
                      )}
                      {detailData.genres.length > 0 && (
                        <span>{detailData.genres.map((genre) => genre.name).join(', ')}</span>
                      )}
                    </div>
                    <section className="detail-my-record" aria-label="내 기록">
                      <p className="detail-my-label">MY RECORD</p>
                      <p className="detail-watched">{formatKoreanDate(detailRecord.watchedAt)}</p>
                      <div className="detail-rating-row">
                        <Stars value={detailRecord.rating} label={`${detailRecord.rating}점`} />
                        <strong>{detailRecord.rating.toFixed(1).replace('.0', '')} / 5</strong>
                      </div>
                      <blockquote className="detail-review">
                        {detailRecord.review ? `“${detailRecord.review}”` : '한줄평 없음'}
                      </blockquote>
                      <div className="top-toggle-row">
                        <button
                          type="button"
                          className={detailRecord.topRank ? 'top-toggle active' : 'top-toggle'}
                          onClick={() => addToTop(detailRecord)}
                        >
                          ♛ {detailRecord.topRank ? `TOP 3 · ${detailRecord.topRank}위` : '인생 영화 TOP 3에 추가'}
                        </button>
                        {detailRecord.topRank && (
                          <label className="rank-change">
                            순위 바꾸기
                            <select
                              value={detailRecord.topRank}
                              onChange={(event) =>
                                changeTopRank(detailRecord, Number(event.target.value) as 1 | 2 | 3)
                              }
                            >
                              <option value={1}>1</option>
                              <option value={2}>2</option>
                              <option value={3}>3</option>
                            </select>
                          </label>
                        )}
                      </div>
                      {topReplacementOpen && (
                        <div className="top-replacement">
                          <p>TOP 3가 가득 찼어요. 바꿀 영화를 선택하세요</p>
                          <div className="top-replacement-list">
                            {topRecords.map((record) => (
                              <button type="button" key={record.id} onClick={() => replaceTopRecord(record)}>
                                {record.posterPath ? (
                                  <img src={`${TMDB_IMAGE}${record.posterPath}`} alt="" />
                                ) : (
                                  <span aria-hidden="true">🎬</span>
                                )}
                                <span>{record.title}</span>
                              </button>
                            ))}
                          </div>
                          <button type="button" className="replacement-cancel" onClick={() => setTopReplacementOpen(false)}>
                            취소
                          </button>
                        </div>
                      )}
                    </section>
                  </div>
                </div>
              ) : null}

              {detailData && (
                <div className="detail-secondary">
                  {detailData.credits && (
                    <>
                      <p className="detail-credit">
                        <strong>감독</strong>
                        {detailData.credits.crew
                          .filter((person) => person.job === 'Director')
                          .map((person) => person.name)
                          .join(', ') || '정보 없음'}
                      </p>
                      {detailData.credits.cast.length > 0 && (
                        <div className="detail-cast">
                          <div className="detail-cast-summary">
                            {detailData.credits.cast.slice(0, 4).map((person) => (
                              <span className="cast-chip" key={person.id}>{person.name}</span>
                            ))}
                          </div>
                          {detailData.credits.cast.length > 4 && (
                            <button
                              type="button"
                              className="detail-expand-button"
                              onClick={() => setCastExpanded((expanded) => !expanded)}
                            >
                              {castExpanded ? '출연진 접기' : '출연진 전체 보기'}
                            </button>
                          )}
                          {castExpanded && (
                            <div className="detail-cast-expanded">
                              {detailData.credits.cast.slice(0, 8).map((person) => (
                                <span key={person.id}>
                                  {person.name}
                                  {person.character && <small>{person.character}</small>}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                  {detailData.overview && (
                    <div className="detail-overview-block">
                      <p
                        ref={overviewRef}
                        className={overviewExpanded ? 'detail-overview expanded' : 'detail-overview'}
                      >
                        {detailData.overview}
                      </p>
                      {overviewNeedsToggle && (
                        <button
                          type="button"
                          className="detail-expand-button overview-toggle"
                          onClick={() => setOverviewExpanded((expanded) => !expanded)}
                        >
                          {overviewExpanded ? '접기' : '개요 더 보기'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {detailRecord.tmdbId && detailStatus === 'ready' && (
                <p className="tmdb-credit">Data provided by TMDB</p>
              )}
            </section>

            <div className="detail-actions">
              <button type="button" onClick={() => {
                setDetailOpen(false)
                openEditModal(detailRecord)
              }}>수정</button>
              <button type="button" className="delete-button" onClick={() => {
                deleteRecord(detailRecord.id)
                setDetailOpen(false)
              }}>삭제</button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

export default App
