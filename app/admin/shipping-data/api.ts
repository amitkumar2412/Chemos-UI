import { apiClient } from '@/lib/apiClient';
import type { Vessel } from './data';
import type { ShipInventoryRow } from './inventoryApi';

/**
 * One row of GET /ship-inventory (the old /mainshipdata raw columns are gone).
 * The inventory feed carries no live-position or particulars columns (lat/lon, speed,
 * course, mmsi, imo, callsign, country, size, ...). Those Vessel fields fall back to
 * defaults below until the backend adds them.
 */
type ApiShipRow = Omit<ShipInventoryRow, 'ship_id'> & { ship_id: number };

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

function str(v: string | number | null | undefined, fallback = '—'): string {
  if (v === null || v === undefined || v === '') return fallback;
  return String(v);
}

function num(v: number | null | undefined, fallback = 0): number {
  if (v === null || v === undefined || Number.isNaN(v)) return fallback;
  return v;
}

function iso(v: string | null | undefined, fallback?: string): string {
  return str(v, fallback ?? new Date().toISOString());
}

export function mapApiRowToVessel(row: ApiShipRow): Vessel {
  return {
    // Vessel Particulars (only ship_id / name / type / subtype exist in /ship-inventory)
    ship_id: row.ship_id ?? null,
    mmsi: `ship-${row.ship_id}`, // no real MMSI in the feed — stable unique key per ship
    imo: '—',
    vessel_name: str(row.vessel_name, 'Unknown Vessel'),
    vessel_type: str(row.vessel_type, '—'),
    vessel_subtype: str(row.vessel_subtype ?? row.vessel_type, '—'),
    vessel_country: '—',
    flag: '—',
    callsign: '—',
    loa_m: 0,
    width_m: 0,
    size_class: '—',
    market_name: '—',
    year_built: '—',
    home_port: '—',
    transponder_class: '—',

    // Live Position (not in /ship-inventory)
    lat: 0,
    lng: 0,
    speed_kn: 0,
    course_deg: 0,
    heading_deg: 0,
    draught_m: 0,
    rate_of_turn: 0,
    navigational_status: '—',
    current_area: str(row.current_area, '—'),
    area_code: str(row.area_code, '—'),
    position_position_utc: iso(null),
    position_vessel_local_time: iso(null),
    position_timezone: 0,
    position_station_type: '—',
    position_scraped_at: iso(row.last_updated_at),

    // Voyage
    voyage_departure_port_name: str(row.voyage_departure_port_name),
    voyage_departure_unlocode: '—',
    voyage_departure_utc: iso(row.voyage_departure_utc),
    voyage_departure_label: str(row.voyage_departure_label, '—'),
    voyage_arrival_port_name: str(row.voyage_arrival_port_name),
    voyage_arrival_unlocode: '—',
    voyage_arrival_utc: iso(row.voyage_eta_utc), // backend already falls back to arrival time
    voyage_arrival_label: '—',
    voyage_eta_utc: iso(row.voyage_eta_utc),
    voyage_eta_timezone: 0,
    voyage_reported_destination: '—',
    voyage_progress: 0,
    voyage_distance_travelled: null,
    voyage_distance_to_go: null,
    voyage_load_condition: '—',

    // Derived
    status: mapStatus(null),

    // Summaries
    vessel_summary_position: '',
    vessel_summary_particulars: '',

    // Tracking
    vessel_first_seen_at: iso(null),
    vessel_updated_at: iso(row.vessel_updated_at),
    voyage_first_seen_at: iso(null),
    voyage_last_seen_at: iso(null),
    synced_at: iso(row.last_updated_at),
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
      'GET /ship-inventory returned ships but no position data (lat/lon). ' +
      'The live map needs position fields added to /ship-inventory by the backend.'
    );
  }

  const seen = new Map<string, Vessel>();
  for (const v of vessels) {
    if (!seen.has(v.mmsi)) seen.set(v.mmsi, v);
  }
  return Array.from(seen.values());
}
