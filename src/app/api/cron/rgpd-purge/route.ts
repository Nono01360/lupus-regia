import { NextResponse } from 'next/server';
import { createAdminSupabase } from '@/lib/supabase/server';

export async function GET(request: Request) {
  // Vérification facultative du secret Cron Vercel si configuré dans les variables d'environnement
  const authHeader = request.headers.get('authorization');
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = createAdminSupabase();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  // Rechercher les parties terminées depuis plus de 30 jours
  const { data: expiredGames, error } = await supabase
    .from('games')
    .select('id')
    .eq('status', 'finished')
    .lt('finished_at', thirtyDaysAgo);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let purgedPhotosCount = 0;

  for (const game of expiredGames ?? []) {
    const { data: files } = await supabase.storage.from('player-photos').list(game.id);
    if (files && files.length > 0) {
      const paths = files.map((f) => `${game.id}/${f.name}`);
      await supabase.storage.from('player-photos').remove(paths);
      purgedPhotosCount += paths.length;
    }

    // Anonymiser les noms civils tout en conservant les statistiques de rôles
    await supabase
      .from('players')
      .update({
        full_name: 'Joueur Anonymisé (RGPD)',
        photo_url: null,
        mj_private_notes: null,
      })
      .eq('game_id', game.id);
  }

  return NextResponse.json({
    status: 'ok',
    purgedGames: expiredGames?.length ?? 0,
    purgedPhotos: purgedPhotosCount,
    executedAt: new Date().toISOString(),
  });
}