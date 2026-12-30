import { apiClient } from '@/lib/apiClient';
import type { Vessel } from './data';

/**
 * One row of GET /ship-inventory. Core columns are fixed (see ShipInventoryRow); the
 * position / particulars columns may arrive under different names, so they are looked
 * up through the alias lists in `pick()` below.
 */
type ApiShipRow = Record<string, unknown>;

interface ApiResponse {
  total: number;
  limit: number;
  offset: number;
  data: ApiShipRow[];
}

function mapStatus(raw: string | null): Vessel['status'] {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('moor')) return 'Moored';
  if (s.includes('anchor')) return 'At Anchor';
  if (s.includes('underway') || s.includes('engine') || s.includes('sailing')) return 'Underway';
  return 'In Port';
}

/** First non-empty value among the candidate field names (case-insensitive). */
function pick(row: ApiShipRow, names: string[]): unknown {
  const lower = new Map<string, unknown>();
  for (const k of Object.keys(row)) lower.set(k.toLowerCase(), row[k]);
  for (const n of names) {
    const v = row[n] ?? lower.get(n.toLowerCase());
    if (v !== null && v !== undefined && v !== '') return v;
  }
  return undefined;
}

const A = {
  lat: ['latitude', 'lat', 'position_lat', 'position_latitude', 'vessel_lat', 'current_lat', 'current_latitude'],
  lng: ['longitude', 'lon', 'lng', 'long', 'position_lon', 'position_lng', 'position_longitude', 'vessel_lon', 'current_lon', 'current_longitude'],
  speed: ['speed_kn', 'speed', 'speed_knots', 'sog', 'position_speed'],
  course: ['course_deg', 'course', 'cog', 'position_course'],
  heading: ['heading_deg', 'heading', 'position_heading'],
  draught: ['draught_m', 'draught', 'position_draught'],
  rot: ['rate_of_turn', 'rot', 'position_rate_of_turn'],
  mmsi: ['mmsi', 'vessel_mmsi'],
  imo: ['imo', 'vessel_imo'],
  callsign: ['callsign', 'call_sign', 'vessel_callsign'],
  country: ['vessel_country', 'country', 'flag_country'],
  flag: ['flag', 'country_code', 'vessel_country_code', 'flag_code'],
  loa: ['loa_m', 'length', 'vessel_length', 'loa'],
  width: ['width_m', 'width', 'vessel_width', 'beam'],
  sizeClass: ['size_class', 'size_class_name', 'vessel_size_class_name'],
  market: ['market_name', 'vessel_market_name'],
  year: ['year_built', 'vessel_year_built'],
  homePort: ['home_port', 'vessel_home_port'],
  transponder: ['transponder_class', 'vessel_ais_transponder_class'],
  navStatus: ['navigational_status', 'nav_status', 'navigation_status', 'position_navigational_status', 'status'],
  positionUtc: ['position_position_utc', 'position_utc', 'position_time', 'last_position_utc', 'position_updated_at'],
  localTime: ['position_vessel_local_time', 'vessel_local_time'],
  tz: ['position_timezone', 'timezone'],
  stationType: ['position_station_type', 'station_type'],
  depUnlocode: ['voyage_departure_unlocode', 'departure_unlocode'],
  arrUnlocode: ['voyage_arrival_unlocode', 'arrival_unlocode'],
  arrUtc: ['voyage_arrival_utc', 'arrival_utc'],
  arrLabel: ['voyage_arrival_label', 'arrival_label'],
  etaTz: ['voyage_eta_timezone'],
  destination: ['voyage_reported_destination', 'reported_destination', 'destination'],
  progress: ['voyage_progress', 'progress'],
  travelled: ['voyage_distance_travelled', 'distance_travelled'],
  toGo: ['voyage_distance_to_go', 'distance_to_go'],
  load: ['voyage_load_condition', 'load_condition'],
  summaryPos: ['vessel_summary_position'],
  summaryPart: ['vessel_summary_particulars'],
  firstSeen: ['vessel_first_seen_at'],
  voyFirst: ['voyage_first_seen_at'],
  voyLast: ['voyage_last_seen_at'],
};

function str(v: unknown, fallback = '—'): string {
  if (v === null || v === undefined || v === '') return fallback;
  return String(v);
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function num(v: unknown, fallback = 0): number {
  return numOrNull(v) ?? fallback;
}

function iso(v: unknown, fallback?: string): string {
  return str(v, fallback ?? new Date().toISOString());
}

export function mapApiRowToVessel(row: ApiShipRow): Vessel {
  const g = (names: string[]) => pick(row, names);
  const shipId = numOrNull(g(['ship_id', 'vessel_ship_id', 'id']));
  const navStatus = g(A.navStatus);
  const arrUtc = g(A.arrUtc);
  const eta = g(['voyage_eta_utc', 'eta_utc', 'eta']) ?? arrUtc; // backend already falls back to arrival
  const synced = g(['last_updated_at', 'synced_at']);

  return {
    // Vessel Particulars
    ship_id: shipId,
    mmsi: str(g(A.mmsi), `ship-${shipId}`), // stable unique key when the feed has no MMSI
    imo: str(g(A.imo), '—'),
    vessel_name: str(g(['vessel_name', 'vessel_ais_name', 'name']), 'Unknown Vessel'),
    vessel_type: str(g(['vessel_type', 'type']), '—'),
    vessel_subtype: str(g(['vessel_subtype']) ?? g(['vessel_type', 'type']), '—'),
    vessel_country: str(g(A.country), '—'),
    flag: str(g(A.flag), '—'),
    callsign: str(g(A.callsign), '—'),
    loa_m: num(g(A.loa)),
    width_m: num(g(A.width)),
    size_class: str(g(A.sizeClass), '—'),
    market_name: str(g(A.market), '—'),
    year_built: str(g(A.year), '—'),
    home_port: str(g(A.homePort), '—'),
    transponder_class: str(g(A.transponder), '—'),

    // Live Position
    lat: num(g(A.lat)),
    lng: num(g(A.lng)),
    speed_kn: num(g(A.speed)),
    course_deg: num(g(A.course)),
    heading_deg: num(g(A.heading)),
    draught_m: num(g(A.draught)),
    rate_of_turn: num(g(A.rot)),
    navigational_status: str(navStatus, '—'),
    current_area: str(g(['current_area', 'position_area_name', 'area_name']), '—'),
    area_code: str(g(['area_code', 'position_area_code']), '—'),
    position_position_utc: iso(g(A.positionUtc), synced as string | undefined),
    position_vessel_local_time: iso(g(A.localTime), g(A.positionUtc) as string | undefined),
    position_timezone: num(g(A.tz)),
    position_station_type: str(g(A.stationType), '—'),
    position_scraped_at: iso(synced),

    // Voyage
    voyage_departure_port_name: str(g(['voyage_departure_port_name', 'departure_port_name', 'departure_port'])),
    voyage_departure_unlocode: str(g(A.depUnlocode)),
    voyage_departure_utc: iso(g(['voyage_departure_utc', 'departure_utc'])),
    voyage_departure_label: str(g(['voyage_departure_label', 'departure_label']), '—'),
    voyage_arrival_port_name: str(g(['voyage_arrival_port_name', 'arrival_port_name', 'arrival_port'])),
    voyage_arrival_unlocode: str(g(A.arrUnlocode)),
    voyage_arrival_utc: iso(arrUtc ?? eta),
    voyage_arrival_label: str(g(A.arrLabel), '—'),
    voyage_eta_utc: iso(eta),
    voyage_eta_timezone: num(g(A.etaTz)),
    voyage_reported_destination: str(g(A.destination)),
    voyage_progress: num(g(A.progress)),
    voyage_distance_travelled: numOrNull(g(A.travelled)),
    voyage_distance_to_go: numOrNull(g(A.toGo)),
    voyage_load_condition: str(g(A.load)),

    // Derived
    status: mapStatus(navStatus == null ? null : String(navStatus)),

    // Summaries
    vessel_summary_position: str(g(A.summaryPos), ''),
    vessel_summary_particulars: str(g(A.summaryPart), ''),

    // Tracking
    vessel_first_seen_at: iso(g(A.firstSeen)),
    vessel_updated_at: iso(g(['vessel_updated_at'])),
    voyage_first_seen_at: iso(g(A.voyFirst)),
    voyage_last_seen_at: iso(g(A.voyLast)),
    synced_at: iso(synced),
  };
}

// The backend caps `limit` at 10, so the full fleet is fetched page by page.
const PAGE_SIZE = 10;

async function fetchPage(offset: number): Promise<ApiResponse> {
  return apiClient.get<ApiResponse>('/ship-inventory', {
    params: { limit: PAGE_SIZE, offset },
  });
}

export async function fetchShippingData(signal?: AbortSignal): Promise<Vessel[]> {
  const first = await fetchPage(0);
  const rows = [...(Array.isArray(first?.data) ? first.data : [])];
  const total = first?.total ?? rows.length;

  const offsets: number[] = [];
  for (let o = PAGE_SIZE; o < total; o += PAGE_SIZE) offsets.push(o);

  // Fetch remaining pages in small concurrent batches.
  const BATCH = 5;
  for (let i = 0; i < offsets.length && !signal?.aborted; i += BATCH) {
    const pages = await Promise.all(offsets.slice(i, i + BATCH).map(fetchPage));
    for (const p of pages) if (Array.isArray(p?.data)) rows.push(...p.data);
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  const vessels = rows
    .map(mapApiRowToVessel)
    .filter((v) => Number.isFinite(v.lat) && Number.isFinite(v.lng) && (v.lat !== 0 || v.lng !== 0));

  if (rows.length > 0 && vessels.length === 0) {
    throw new Error(
      `GET /ship-inventory returned ${rows.length} ships but none has usable coordinates. ` +
      `Fields received: ${Object.keys(rows[0]).join(', ')}. ` +
      'Add the latitude/longitude field name to the alias lists (A.lat / A.lng) in shipping-data/api.ts.'
    );
  }

  const seen = new Map<string, Vessel>();
  for (const v of vessels) {
    if (!seen.has(v.mmsi)) seen.set(v.mmsi, v);
  }
  return Array.from(seen.values());
}
