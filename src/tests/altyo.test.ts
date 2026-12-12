// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseActivityXml } from '../lib/gpxParser';
import {
  analyzeCompletedActivity,
  applyUnavailabilityWindow,
  generateTrainingPlan,
  rescheduleSessionWithLoadCheck
} from '../lib/coachingEngine';
import { DEMO_USER_ID } from '../data/demoAccount';

const SAMPLE_GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ALTYO-Test">
  <trk>
    <name>Test Trail Col</name>
    <trkseg>
      <trkpt lat="44.5650" lon="6.4950"><ele>1000</ele><time>2026-12-12T08:00:00Z</time></trkpt>
      <trkpt lat="44.5740" lon="6.4950"><ele>1250</ele><time>2026-12-12T08:10:00Z</time></trkpt>
      <trkpt lat="44.5830" lon="6.4950"><ele>1500</ele><time>2026-12-12T08:20:00Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>`;

describe('ALTYO v4.3 Core Engines', () => {
  it('parses GPX file, computes distance, elevation gain, splits and deduplication hash', () => {
    const act = parseActivityXml(SAMPLE_GPX, 'fallback', 'user_1', 'trail');
    expect(act.title).toBe('Test Trail Col');
    expect(act.distanceKm).toBeGreaterThan(1.8);
    expect(act.elevationGainM).toBe(500);
    expect(act.splits.length).toBeGreaterThanOrEqual(2);
    expect(act.hash).toContain('2026-12-12_3_');
  });

  it('generates multi-week multisport training plan with taper phase', () => {
    const future = new Date(Date.now() + 28 * 86400000).toISOString().slice(0, 10);
    const sessions = generateTrainingPlan(
      {
        id: 'prog_1',
        userId: 'user_1',
        title: 'Trail 35km',
        sport: 'trail',
        level: 'intermediaire',
        experienceYears: 2,
        goalDescription: 'Finir frais',
        goalDate: future,
        daysPerWeek: 3,
        weeklyHours: 5,
        preferences: '',
        equipment: '',
        constraints: '',
        limitations: '',
        milestones: [],
        createdAt: new Date().toISOString()
      },
      []
    );
    expect(sessions.length).toBe(12);
    expect(sessions.some((s) => s.phase === 'affutage')).toBe(true);
  });

  it('reschedules session with automatic load protection and handles unavailability', () => {
    const baseSessions = [
      {
        id: 's1',
        userId: 'u1',
        date: '2026-12-15',
        sport: 'running' as const,
        title: 'VMA',
        sessionType: 'VMA',
        phase: 'developpement' as const,
        targetDurationMin: 60,
        intensityZone: 'Z5' as const,
        targetLoad: 75,
        description: 'VMA',
        status: 'planned' as const
      },
      {
        id: 's2',
        userId: 'u1',
        date: '2026-12-16',
        sport: 'trail' as const,
        title: 'Sortie longue',
        sessionType: 'Sortie longue',
        phase: 'developpement' as const,
        targetDurationMin: 90,
        intensityZone: 'Z2' as const,
        targetLoad: 80,
        description: 'SL',
        status: 'planned' as const
      }
    ];

    const moved = rescheduleSessionWithLoadCheck(baseSessions, 's1', '2026-12-16');
    const s1 = moved.find((s) => s.id === 's1')!;
    expect(s1.intensityZone).toBe('Z2');
    expect(s1.targetDurationMin).toBeLessThan(60);

    const shifted = applyUnavailabilityWindow(moved, '2026-12-15', '2026-12-18');
    expect(shifted.every((s) => s.date > '2026-12-18')).toBe(true);
  });

  it('generates explainable AI coach recommendation after high-load activity', () => {
    const act = parseActivityXml(SAMPLE_GPX, 'Trail', 'u1', 'trail');
    act.trainingLoad = 160;
    const rec = analyzeCompletedActivity(act, [], [], 'analytique');
    expect(rec.summary).toContain('Bilan métrique');
    expect(rec.status).toBe('pending');
    expect(DEMO_USER_ID).not.toBe('u1');
  });
});
