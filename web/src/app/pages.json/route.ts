import { buildPosts } from '@/lib/blog';
import { blogUrl, playerUrl, postUrl, teraboxPlayerUrl } from '@/lib/format';
import { site } from '@/lib/site';

// Written to out/pages.json at build time. The link-gate server picks random pages from it for its steps, so it only
// lists pages that show the gate (components/shell/ContentPage).
export const dynamic = 'force-static';

export async function GET() {
  const posts = await buildPosts();
  return Response.json([
    { slug: blogUrl, title: `${site.name} blog` },
    { slug: playerUrl, title: 'Player' },
    { slug: teraboxPlayerUrl, title: 'Terabox Player' },
    ...posts.map((post) => ({ slug: postUrl(post.slug), title: post.title })),
  ]);
}
