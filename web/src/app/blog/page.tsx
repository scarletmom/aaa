import BlogList from '@/components/blog/BlogList';
import ContentPage from '@/components/shell/ContentPage';
import Intro from '@/components/ui/Intro';
import JsonLd from '@/components/ui/JsonLd';
import { buildPosts, summaryOf } from '@/lib/blog';
import { postUrl } from '@/lib/format';
import { pageMetadata } from '@/lib/seo';
import { absoluteUrl } from '@/lib/site';

const description = 'Guides to finding videos, watching Terabox links, the player’s shortcuts and what Free and Pro include.';

export const metadata = pageMetadata({ title: 'Blog: guides and tips', description, path: '/blog/' });

export default async function BlogPage() {
  const posts = await buildPosts();
  return (
    <ContentPage>
      <JsonLd
        data={{
          '@type': 'Blog',
          name: 'iplays.link blog',
          url: absoluteUrl('/blog/'),
          description,
          blogPost: posts.map((post) => ({ '@type': 'BlogPosting', headline: post.title, url: absoluteUrl(postUrl(post.slug)), datePublished: post.publishedAt })),
        }}
      />
      <Intro title="Blog">Guides and tips for getting more out of iplays.link.</Intro>
      <BlogList posts={posts.map(summaryOf)} />
    </ContentPage>
  );
}
