export type Box = [number, number, number, number]

export interface User { id: number; email: string; name: string; is_demo: boolean; created_at: string }

export interface Detection {
  id: number; category: string; label: string; confidence: number; box: Box
  position: string | null; anchor: string | null; is_belonging: boolean
  sightings: { object_id: number; object_name: string; verdict: Verdict; score: number }[]
}
export interface Capture {
  id: number; room_id: number; source: 'camera' | 'upload' | 'demo'; width: number; height: number
  captured_at: string; confirmed_until: string | null; model: string | null; inference_ms: number | null
  session_id: number | null; detection_count: number; detections?: Detection[]; room_name?: string
}
export interface Camera { id: number; room_id: number; kind: string; label: string; device_key: string | null; last_seen_at: string | null }
export interface Session {
  id: number; room_id: number; camera_id: number | null; status: 'active' | 'paused' | 'stopped'; interval_s: number
  started_at: string; ended_at: string | null; last_capture_at: string | null; capture_count: number
  skipped_count: number; stale: boolean; end_reason: string | null
}
export interface Room {
  id: number; name: string; kind: string; capture_interval_s: number | null; created_at: string
  cameras: Camera[]; capture_count: number; latest_capture: Capture | null; latest_detections: Detection[]
  session: Session | null
}
export type Verdict = 'match' | 'possible' | 'category'
export type SearchStatus = 'seen_latest' | 'not_in_latest' | 'uncertain' | 'not_found' | 'not_understood'

export interface Sighting {
  detection_id: number; capture_id: number; room_id: number; room_name: string; category: string; label: string
  detection_confidence: number; recognition_score: number | null; verdict: Verdict; box: Box
  position: string | null; anchor: string | null; seen_at: string; confirmed_until: string | null
  image: { id: number; width: number; height: number; source: string }
  in_latest_capture: boolean; room_latest_capture_at: string | null
}
export interface SearchResult {
  understood: { query: string; categories: string[]; keywords: string[]; target: 'object' | 'category' | null }
  alternatives: { id: number; name: string; category: string }[]
  rooms_searched: number
  object: { id: number; name: string; category: string; has_references: boolean } | null
  category: string | null; label: string | null; status: SearchStatus; message: string
  result: Sighting | null; history: Sighting[]; fallback?: 'category'
  ambiguity_note?: string
  newer_uncertain?: Sighting
  stats: { captures_in_scope?: number; candidate_detections?: number; sightings?: number; reliable_sightings?: number }
  took_ms: number
}
export interface RefImage { id: number; crop: Box; crop_source: string; quality: string; created_at: string }
export interface MyObject {
  id: number; name: string; category: string; description: string; aliases: string[]; created_at: string
  references: RefImage[]
  recognition: { state: 'ready' | 'weak' | 'category_only'; text: string }
  last_seen?: { w?: number; h?: number; status: SearchStatus; room_name?: string; seen_at?: string; position?: string | null; capture_id?: number; box?: Box; verdict?: Verdict; score?: number | null }
  sighting_count?: number; warnings?: string[]; backfilled?: number
}
export interface ActivityItem { id: number; kind: string; message: string; room_id: number | null; room_name: string | null; data: Record<string, unknown>; created_at: string }
export interface Settings {
  capture_interval_s: number; retention_days: number; store_full_resolution: boolean; jpeg_quality: number
  skip_unchanged_frames: boolean; keep_frames_without_detections: boolean; min_confidence: number
  camera_consent_at: string | null
}
export interface Meta {
  detector: { available: boolean; model: string; classes: string[]; error: string | null }
  embedder: { available: boolean }
  belongings: { id: string; label: string }[]
  intervals: number[]
}
export interface CaptureResult {
  skipped: boolean; reason?: string; capture_id?: number; confirms_capture_id?: number; inference_ms?: number; model?: string
  detections?: { id: number; category: string; confidence: number; box: Box; position: string | null }[]
  sightings?: { object_id: number; object_name: string; verdict: Verdict; score: number; detection_id: number }[]
}
export interface Dashboard {
  counts: { rooms: number; captures: number; belonging_detections: number; objects: number }
  recent_sightings: { object_id: number; object_name: string; room_name: string; seen_at: string; capture_id: number; position: string | null; verdict: Verdict; score: number; box: Box; w: number; h: number }[]
  recent_detected: { category: string; label: string; room_name: string; seen_at: string; capture_id: number; confidence: number; box: Box }[]
}

export interface JourneyStop {
  index: number; room_id: number; room_name: string; position: string | null; anchor: string | null
  center: [number, number]; box: Box; first_seen: string; last_seen: string; observations: number; captures: number
  capture_id: number; image: { id: number; width: number; height: number; source: string }
  confidence: number; verdict: string; score: number | null
}
export interface JourneyMove { from: number; to: number; left_after: string; arrived_by: string; cross_room: boolean; distance: number | null }
export interface JourneyRoom {
  room_id: number; room_name: string; stops: number[]
  background: { id: number; width: number; height: number; source: string; captured_at: string } | null
}
export interface JourneySession { id: number; room_id: number; room_name: string; started_at: string; ended_at: string | null; capture_count: number; status: string }
export interface Journey {
  object: { id: number; name: string; category: string } | null; category: string; label: string
  stops: JourneyStop[]; moves: JourneyMove[]; rooms: JourneyRoom[]; sessions: JourneySession[]
  summary: { observations: number; stops: number; moves: number; room_changes: number; first_seen: string | null; last_seen: string | null }
}
