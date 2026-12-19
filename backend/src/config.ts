import { ORG_ID } from '@cockpit/protocol';
import type { CockpitAuthMode } from '@cockpit/protocol';

const env = process.env;

function parseCockpitAuthMode(raw: string | undefined): CockpitAuthMode {
  if (!raw || raw === 'open') return 'open';
  if (raw === 'token' || raw === 'disabled') return raw;
  throw new Error(`Invalid COCKPIT_AUTH_MODE: ${raw}`);
}

export const config = {
  port: Number(env.PORT ?? 4000),
  simSharedSecret: env.SIM_SHARED_SECRET ?? 'sim-secret',
  simUrl: env.SIM_URL ?? 'http://localhost:4100',
  corsOrigin: (env.CORS_ORIGIN ?? '*').split(','),
  orgId: env.ORG_ID ?? ORG_ID,
  videoApiUrl: env.VIDEO_API_URL ?? 'http://localhost:9997',
  videoRtspInternal: env.VIDEO_RTSP_INTERNAL ?? 'rtsp://localhost:8554',
  videoWhepPublicUrl: env.VIDEO_WHEP_PUBLIC_URL ?? 'http://localhost:8889',
  videoSampleFiles: (env.VIDEO_SAMPLE_FILES ?? '/samples/sample-1.mp4,/samples/sample-2.mp4,/samples/sample-3.mp4,/samples/sample-4.mp4')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  videoAutostart: (env.VIDEO_AUTOSTART ?? 'true') === 'true',
  dbPath: env.DB_PATH ?? '/data/cockpit.db',
  cockpitAuthMode: parseCockpitAuthMode(env.COCKPIT_AUTH_MODE),
  cockpitAuthToken: env.COCKPIT_AUTH_TOKEN ?? '',
};
