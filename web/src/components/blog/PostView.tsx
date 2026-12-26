import Link from 'next/link';
import type { ReactNode } from 'react';
import { type Post, type PostSummary, readTime } from '@/lib/blog';
import { blogUrl, formatStaticDate } from '@/lib/format';
import { BackIcon } from '../ui/Icons';
import { sectionTitle } from '../ui/styles';
import PostBody from './PostBody';
import PostCard from './PostCard';
import ShareButton from './ShareButton';

/** One blog post, with a few more to read after it. */
export default function PostView({ post, more, children }: { post: Post; more: PostSummary[]; children?: ReactNode }) {
  return (
    <>
      <article className="mx-auto max-w-[720px]">
        <Link href={blogUrl} className="-ml-1 inline-flex h-11 items-center gap-1.5 text-[15px] font-semibold text-muted hover:text-fg"><BackIcon />Blog</Link>
        <h1 className="title mt-2 text-[clamp(30px,7.4vw,46px)]">{post.title}</h1>
        <p className="mt-4 text-[18px] leading-relaxed text-fg-2">{post.summary}</p>
        <div className="mt-5 flex items-center justify-between gap-4 text-[15px] text-muted">
          <p>
            {post.author && <>{post.author}, </>}
            <time dateTime={post.publishedAt}>{formatStaticDate(post.publishedAt)}</time>, {readTime(post.body)} min read
          </p>
          <ShareButton title={post.title} />
        </div>
        {post.image && <img src={post.image} alt={post.imageAlt} fetchPriority="high" className="mt-6 mb-9 aspect-[16/9] w-full rounded-2xl bg-surface-2 object-cover sm:rounded-3xl" />}
        <PostBody body={post.body} />
        {children}
      </article>
      {more.length > 0 && (
        <section aria-labelledby="more-title" className="mt-16">
          <h2 id="more-title" className={sectionTitle}>Keep reading</h2>
          <ul className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {more.map((item, index) => <li key={item.slug} className={index === 2 ? 'sm:max-xl:hidden' : undefined}><PostCard post={item} headingLevel="h3" /></li>)}
          </ul>
        </section>
      )}
    </>
  );
}
