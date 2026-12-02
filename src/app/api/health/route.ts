import { NextResponse } from 'next/server';
import { createAdminSupabase } from '@/lib/supabase/server';

export async function GET() {
  try {
    const supabase = createAdminSupabase();
    const { error } = await supabase.from('platform_config').select('id').eq('id', 1).single();

    if (error) {
      return NextResponse.json({ status: 'degraded', error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      status: 'ok',
      service: 'LUPUS REGIA',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { status: 'error', message: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    );
  }
}