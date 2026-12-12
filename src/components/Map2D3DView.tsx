import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import maplibregl from 'maplibre-gl';
import { Layers, Play, Pause, Compass, Box, Map as MapIcon } from 'lucide-react';
import { ActivityRecord } from '../types/altyo';

interface Props {
  activities: ActivityRecord[];
}

type BaseLayerId = 'osm' | 'topo' | 'satellite';

const TILE_LAYERS: Record<BaseLayerId, { label: string; url: string; attribution: string }> = {
  osm: {
    label: 'OpenStreetMap',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap'
  },
  topo: {
    label: 'Topographique (OpenTopoMap)',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '© OpenTopoMap (CC-BY-SA)'
  },
  satellite: {
    label: 'Satellite (Esri World Imagery)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '© Esri'
  }
};

export const Map2D3DView: React.FC<Props> = ({ activities }) => {
  const gpsActivities = activities.filter((a) => a.points.length >= 2);
  const [primaryId, setPrimaryId] = useState<string>(gpsActivities[0]?.id || '');
  const [compareId, setCompareId] = useState<string>('');
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [baseLayer, setBaseLayer] = useState<BaseLayerId>('topo');
  const [pitch, setPitch] = useState<number>(60);
  const [bearing, setBearing] = useState<number>(25);
  const [replayIdx, setReplayIdx] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);

  const map2dRef = useRef<HTMLDivElement | null>(null);
  const leafletInstance = useRef<L.Map | null>(null);
  const replayMarkerRef = useRef<L.CircleMarker | null>(null);

  const map3dRef = useRef<HTMLDivElement | null>(null);
  const maplibreInstance = useRef<maplibregl.Map | null>(null);

  const primaryTrack = gpsActivities.find((a) => a.id === primaryId) || gpsActivities[0] || null;
  const compareTrack = gpsActivities.find((a) => a.id === compareId) || null;

  useEffect(() => {
    if (!primaryTrack && gpsActivities[0]) {
      setPrimaryId(gpsActivities[0].id);
    }
  }, [gpsActivities, primaryTrack]);

  // Animation de rejeu progressif
  useEffect(() => {
    if (!playing || !primaryTrack) return;
    const timer = setInterval(() => {
      setReplayIdx((prev) => {
        if (prev + 1 >= primaryTrack.points.length) {
          setPlaying(false);
          return 0;
        }
        return prev + 1;
      });
    }, 220);
    return () => clearInterval(timer);
  }, [playing, primaryTrack]);

  // Carte 2D Leaflet
  useEffect(() => {
    if (viewMode !== '2d' || !map2dRef.current) return;
    if (leafletInstance.current) {
      leafletInstance.current.remove();
      leafletInstance.current = null;
    }

    const center: [number, number] = primaryTrack
      ? [primaryTrack.points[0].lat, primaryTrack.points[0].lon]
      : [44.565, 6.495];

    const map = L.map(map2dRef.current).setView(center, 13);
    const layerInfo = TILE_LAYERS[baseLayer];
    L.tileLayer(layerInfo.url, { attribution: layerInfo.attribution, maxZoom: 18 }).addTo(map);

    const bounds = L.latLngBounds([]);

    if (primaryTrack) {
      const latlngs = primaryTrack.points.map((p) => [p.lat, p.lon] as [number, number]);
      L.polyline(latlngs, { color: '#10b981', weight: 4 }).addTo(map);
      latlngs.forEach((ll) => bounds.extend(ll));

      const pt = primaryTrack.points[Math.min(replayIdx, primaryTrack.points.length - 1)];
      replayMarkerRef.current = L.circleMarker([pt.lat, pt.lon], {
        radius: 7,
        color: '#ffffff',
        fillColor: '#f59e0b',
        fillOpacity: 1
      }).addTo(map);
    }

    if (compareTrack) {
      const latlngs2 = compareTrack.points.map((p) => [p.lat, p.lon] as [number, number]);
      L.polyline(latlngs2, { color: '#38bdf8', weight: 3, dashArray: '6 4' }).addTo(map);
      latlngs2.forEach((ll) => bounds.extend(ll));
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [24, 24] });
    }

    leafletInstance.current = map;
    return () => {
      map.remove();
      leafletInstance.current = null;
    };
  }, [viewMode, baseLayer, primaryTrack, compareTrack]);

  // Mise à jour position marqueur de rejeu 2D
  useEffect(() => {
    if (viewMode === '2d' && replayMarkerRef.current && primaryTrack) {
      const pt = primaryTrack.points[Math.min(replayIdx, primaryTrack.points.length - 1)];
      replayMarkerRef.current.setLatLng([pt.lat, pt.lon]);
    }
  }, [replayIdx, viewMode, primaryTrack]);

  // Carte 3D MapLibre GL avec relief DEM + caméra inclinable
  useEffect(() => {
    if (viewMode !== '3d' || !map3dRef.current) return;
    if (maplibreInstance.current) {
      maplibreInstance.current.remove();
      maplibreInstance.current = null;
    }

    const startPt = primaryTrack?.points[0] || { lat: 44.565, lon: 6.495, ele: 900 };
    const map = new maplibregl.Map({
      container: map3dRef.current,
      style: {
        version: 8,
        sources: {
          topoTiles: {
            type: 'raster',
            tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            attribution: '© OpenTopoMap'
          },
          terrainDem: {
            type: 'raster-dem',
            tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
            encoding: 'terrarium',
            tileSize: 256,
            maxzoom: 14
          }
        },
        layers: [
          {
            id: 'topo-layer',
            type: 'raster',
            source: 'topoTiles'
          }
        ],
        terrain: {
          source: 'terrainDem',
          exaggeration: 1.4
        }
      },
      center: [startPt.lon, startPt.lat],
      zoom: 12.5,
      pitch,
      bearing
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

    map.on('load', () => {
      if (primaryTrack) {
        map.addSource('primary-route', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: primaryTrack.points.map((p) => [p.lon, p.lat, p.ele])
            }
          }
        });
        map.addLayer({
          id: 'primary-route-line',
          type: 'line',
          source: 'primary-route',
          paint: {
            'line-color': '#10b981',
            'line-width': 5
          }
        });
      }

      if (compareTrack) {
        map.addSource('compare-route', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: compareTrack.points.map((p) => [p.lon, p.lat, p.ele])
            }
          }
        });
        map.addLayer({
          id: 'compare-route-line',
          type: 'line',
          source: 'compare-route',
          paint: {
            'line-color': '#38bdf8',
            'line-width': 4,
            'line-dasharray': [2, 2]
          }
        });
      }
    });

    maplibreInstance.current = map;
    return () => {
      map.remove();
      maplibreInstance.current = null;
    };
  }, [viewMode, primaryTrack, compareTrack]);

  // Synchronisation pitch/bearing et caméra rejeu en 3D
  useEffect(() => {
    if (viewMode === '3d' && maplibreInstance.current) {
      maplibreInstance.current.setPitch(pitch);
      maplibreInstance.current.setBearing(bearing);
      if (playing && primaryTrack) {
        const pt = primaryTrack.points[Math.min(replayIdx, primaryTrack.points.length - 1)];
        maplibreInstance.current.easeTo({ center: [pt.lon, pt.lat], duration: 200 });
      }
    }
  }, [pitch, bearing, replayIdx, playing, viewMode, primaryTrack]);

  const currentPoint = primaryTrack?.points[Math.min(replayIdx, primaryTrack.points.length - 1)];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setViewMode('2d')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${
                viewMode === '2d' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" /> Carte 2D
            </button>
            <button
              onClick={() => setViewMode('3d')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${
                viewMode === '3d' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <Box className="w-3.5 h-3.5" /> Relief 3D
            </button>
          </div>

          {viewMode === '2d' && (
            <div className="flex items-center gap-1.5 text-xs">
              <Layers className="w-3.5 h-3.5 text-slate-400" />
              {(['topo', 'osm', 'satellite'] as BaseLayerId[]).map((id) => (
                <button
                  key={id}
                  onClick={() => setBaseLayer(id)}
                  className={`px-2.5 py-1 rounded-lg border ${
                    baseLayer === id
                      ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  {TILE_LAYERS[id].label.split(' ')[0]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-400">Trace principale (Vert)</span>
            <select
              value={primaryTrack?.id || ''}
              onChange={(e) => {
                setPrimaryId(e.target.value);
                setReplayIdx(0);
              }}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
            >
              {gpsActivities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} ({a.distanceKm} km • +{a.elevationGainM}m)
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-400">Comparer avec une 2e trace (Bleu)</span>
            <select
              value={compareId}
              onChange={(e) => setCompareId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
            >
              <option value="">— Aucune comparaison —</option>
              {gpsActivities
                .filter((a) => a.id !== primaryTrack?.id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({a.distanceKm} km • +{a.elevationGainM}m)
                  </option>
                ))}
            </select>
          </label>
        </div>

        {viewMode === '3d' && (
          <div className="grid grid-cols-2 gap-3 text-xs pt-1">
            <label className="space-y-1">
              <span className="text-slate-400">Inclinaison caméra 3D : {pitch}°</span>
              <input
                type="range"
                min={0}
                max={80}
                value={pitch}
                onChange={(e) => setPitch(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 flex items-center gap-1">
                <Compass className="w-3.5 h-3.5" /> Orientation : {bearing}°
              </span>
              <input
                type="range"
                min={-180}
                max={180}
                value={bearing}
                onChange={(e) => setBearing(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </label>
          </div>
        )}
      </div>

      {/* Conteneur carte */}
      <div className="rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 relative">
        {viewMode === '2d' ? (
          <div ref={map2dRef} className="w-full h-80 sm:h-96" />
        ) : (
          <div ref={map3dRef} className="w-full h-80 sm:h-96" />
        )}
      </div>

      {/* Barre d'animation / rejeu du parcours */}
      {primaryTrack && (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => setPlaying((p) => !p)}
            className="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
          >
            {playing ? <><Pause className="w-3.5 h-3.5" /> Pause rejeu</> : <><Play className="w-3.5 h-3.5" /> Rejouer le parcours</>}
          </button>

          <input
            type="range"
            min={0}
            max={Math.max(0, primaryTrack.points.length - 1)}
            value={replayIdx}
            onChange={(e) => setReplayIdx(Number(e.target.value))}
            className="flex-1 min-w-[140px] accent-emerald-500"
          />

          {currentPoint && (
            <div className="text-xs text-slate-300 font-mono">
              Alt: <span className="text-emerald-400 font-bold">{Math.round(currentPoint.ele)} m</span>
              {currentPoint.hr ? ` • FC: ${Math.round(currentPoint.hr)} bpm` : ''}
            </div>
          )}
        </div>
      )}

      {/* Tableau comparatif 2 traces */}
      {primaryTrack && compareTrack && (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2 text-xs">
          <h4 className="font-semibold text-slate-200">Comparaison directe des deux parcours</h4>
          <div className="grid grid-cols-4 gap-2 text-slate-400 border-b border-slate-800 pb-1">
            <span>Indicateur</span>
            <span className="text-emerald-400">Trace 1</span>
            <span className="text-sky-400">Trace 2</span>
            <span>Écart</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <span>Distance</span>
            <span>{primaryTrack.distanceKm} km</span>
            <span>{compareTrack.distanceKm} km</span>
            <span>{(primaryTrack.distanceKm - compareTrack.distanceKm).toFixed(2)} km</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <span>Dénivelé +</span>
            <span>+{primaryTrack.elevationGainM} m</span>
            <span>+{compareTrack.elevationGainM} m</span>
            <span>{primaryTrack.elevationGainM - compareTrack.elevationGainM} m</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <span>Vitesse moy.</span>
            <span>{primaryTrack.avgSpeedKmh} km/h</span>
            <span>{compareTrack.avgSpeedKmh} km/h</span>
            <span>{(primaryTrack.avgSpeedKmh - compareTrack.avgSpeedKmh).toFixed(1)} km/h</span>
          </div>
        </div>
      )}
    </div>
  );
};
