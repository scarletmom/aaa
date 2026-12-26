import Link from 'next/link';
import type { PostSummary } from '@/lib/blog';
import { formatStaticDate, postUrl } from '@/lib/format';

export default function PostCard({ post, headingLevel: Heading = 'h2' }: { post: PostSummary; headingLevel?: 'h2' | 'h3' }) {
  return (
    <Link href={postUrl(post.slug)} className="group flex h-full flex-col overflow-hidden rounded-2xl bg-surface sm:rounded-3xl">
      {post.image && (
        <span className="block aspect-[16/9] overflow-hidden bg-surface-2">
          <img src={post.image} alt={post.imageAlt} loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        </span>
      )}
      <span className="flex flex-1 flex-col p-5">
        <Heading className="text-[18.5px] leading-snug font-semibold underline-offset-4 group-hover:underline">{post.title}</Heading>
        <span className="mt-2 line-clamp-2 text-[15px] text-fg-2">{post.summary}</span>
        <time dateTime={post.publishedAt} className="mt-auto pt-4 text-[14px] text-muted">{formatStaticDate(post.publishedAt)}</time>
      </span>
    </Link>
  );
}
