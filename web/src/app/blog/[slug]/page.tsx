import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PostView from '@/components/blog/PostView';
import ContentPage from '@/components/shell/ContentPage';
import TeraboxLaunch from '@/components/terabox/TeraboxLaunch';
import JsonLd from '@/components/ui/JsonLd';
import { buildPosts, type Post, summaryOf } from '@/lib/blog';
import { blogUrl, postUrl } from '@/lib/format';
import { pageMetadata, SHARE_IMAGE } from '@/lib/seo';
import { absoluteUrl, site } from '@/lib/site';

export const dynamicParams = false;

// A static export needs at least one page here, so a build without posts makes one that says "not found".
const NO_POSTS = 'none';

export async function generateStaticParams() {
  const posts = await buildPosts();
  return posts.length ? posts.map(({ slug }) => ({ slug })) : [{ slug: NO_POSTS }];
}

const findPost = async (slug: string) => (await buildPosts()).find((post) => post.slug === slug);

/** Social networks don't show SVG covers. */
const shareImages = (post: Post) => (post.image && !post.image.endsWith('.svg') ? [{ url: post.image, alt: post.imageAlt }] : [SHARE_IMAGE]);

export async function generateMetadata({ params }: PageProps<'/blog/[slug]'>): Promise<Metadata> {
  const post = await findPost((await params).slug);
  if (!post) return { title: 'Not found', robots: { index: false } };
  const meta = pageMetadata({ title: post.title, description: post.summary, path: postUrl(post.slug) });
  const images = shareImages(post);
  return {
    ...meta,
    openGraph: {
      ...meta.openGraph, type: 'article', images, publishedTime: post.publishedAt, modifiedTime: post.updatedAt, section: post.category, tags: post.tags,
    },
    twitter: { ...meta.twitter, images },
  };
}

export default async function PostPage({ params }: PageProps<'/blog/[slug]'>) {
  const post = await findPost((await params).slug);
  if (!post) notFound();

  const others = (await buildPosts()).filter((other) => other.slug !== post.slug);
  const more = [...others.filter((other) => other.category === post.category), ...others.filter((other) => other.category !== post.category)].slice(0, 3);
  const url = absoluteUrl(postUrl(post.slug));

  return (
    <ContentPage>
      <JsonLd
        data={{
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.summary,
          url,
          mainEntityOfPage: url,
          image: shareImages(post).map((image) => absoluteUrl(image.url)),
          datePublished: post.publishedAt,
          dateModified: post.updatedAt,
          author: { '@type': 'Organization', name: post.author || site.name },
          publisher: { '@type': 'Organization', name: site.name, logo: absoluteUrl('/apple-icon.png') },
        }}
      />
      <JsonLd
        data={{
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Blog', item: absoluteUrl(blogUrl) },
            { '@type': 'ListItem', position: 2, name: post.title, item: url },
          ],
        }}
      />
      <PostView post={post} more={more.map(summaryOf)}>
        {post.category === 'Terabox' && <div className="mt-10 rounded-2xl bg-surface p-5 sm:rounded-3xl sm:p-6"><TeraboxLaunch /></div>}
      </PostView>
    </ContentPage>
  );
}
