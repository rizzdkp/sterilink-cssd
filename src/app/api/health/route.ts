import { NextResponse } from 'next/server';
import { getHealthStatus } from '@/server/health';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const health = await getHealthStatus();
  return NextResponse.json(health, {
    status: health.database === 'ok' ? 200 : 503,
    headers: { 'cache-control': 'no-store' },
  });
}
