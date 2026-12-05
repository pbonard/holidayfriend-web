import { useCallback } from 'react';
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { queryKey } from '@/constants';
import {
  createPost,
  deletePost,
  dwellOnPost,
  getPostDetail,
  listNotInterestedPostIds,
  listPosts,
  listRecommendedPosts,
  listRelatedPosts,
  listUserPosts,
  markNotInterested,
  POST_PAGE_SIZE,
  reportPost,
  updatePost,
} from '@/api/post';
import { useMyProfileBrief } from '@/hooks/useProfile';
import type { Place, PostFeedItem } from '@/types/post';

// the ids of the posts the viewer marked "Not interested", left out of the feeds
function useNotInterestedPostIds() {
  return useQuery({
    queryKey: [queryKey.POST, queryKey.GET_NOT_INTERESTED_POSTS],
    queryFn: listNotInterestedPostIds,
  });
}

export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createPost,
    // every city's feed, the new post is in each of its cities. without it a feed loaded in the last minute
    // (the client's staleTime) would show without it
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: [queryKey.POST] }),
  });
}

// every place the post shows is under queryKey.POST: its page, its cities' feeds, its author's profile
export function useUpdatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updatePost,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: [queryKey.POST] }),
  });
}

// everything about posts is marked stale, but only the city feeds on screen ask again now, so a card deleted from
// the feed leaves it. the post's own page isn't asked for again: it's still on screen until the caller leaves it,
// and would show the post gone for a moment. the rest ask again once they're shown
export function useDeletePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deletePost,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [queryKey.POST],
        refetchType: 'none',
      });
      queryClient.invalidateQueries({
        queryKey: [queryKey.POST, queryKey.GET_CITY_POSTS],
      });
      queryClient.invalidateQueries({
        queryKey: [queryKey.POST, queryKey.GET_RECOMMENDED_POSTS],
      });
    },
  });
}

// all of a city's posts, locals' and travelers', a page at a time: the next one starts after the last post of the
// page before. the explore tabs filter them in the browser, so switching tabs asks for nothing.
// waits for a city: the explore screen knows it only once the profile is loaded
export function useInfiniteCityPosts(place: Place | null) {
  const notInterested = useNotInterestedPostIds();
  // left out as the pages are read and not taken out of the cache: the next page starts after the last post of the
  // page before, and a short page is the last, so taking one out would end the feed early or bring it back
  const hideNotInterested = useCallback(
    (data: InfiniteData<PostFeedItem[], string | undefined>) => {
      const hidden = new Set(notInterested.data);
      return {
        ...data,
        pages: data.pages.map((page) =>
          page.filter((post) => !hidden.has(post.id)),
        ),
      };
    },
    [notInterested.data],
  );
  return useInfiniteQuery({
    queryKey: [queryKey.POST, queryKey.GET_CITY_POSTS, place],
    queryFn: ({ pageParam }) => listPosts(place!, pageParam),
    select: hideNotInterested,
    // waits for the hidden posts so they never show for a moment. a failure to load them shows the feed whole
    // rather than none of it
    enabled: place !== null && !notInterested.isPending,
    initialPageParam: undefined as string | undefined,
    // a short page is the last, so there's no request for an empty one
    getNextPageParam: (lastPage) =>
      lastPage.length < POST_PAGE_SIZE ? undefined : lastPage.at(-1)?.id,
  });
}

// the explored city's posts for the viewer, the best first, a page at a time: the next one starts after the last
// post of the page before. without what they marked "Not interested" nor their own posts, as the related row. the
// server makes its list again for every page and starts it over when it searched the posts again since, so a page can
// bring back posts already loaded: a post shows once, where it came first. waits for a city, null for a tab that isn't
// shown
export function useInfiniteRecommendedPosts(place: Place | null) {
  const notInterested = useNotInterestedPostIds();
  const myProfile = useMyProfileBrief();
  const myId = myProfile.data?.id;
  // left out as the pages are read, as the city's feed: the next page starts after the last post the server sent
  const hideHiddenMineAndRepeated = useCallback(
    (data: InfiniteData<PostFeedItem[], string | undefined>) => {
      const hidden = new Set(notInterested.data);
      const shown = new Set<string>();
      return {
        ...data,
        pages: data.pages.map((page) =>
          page.filter((post) => {
            if (
              hidden.has(post.id) ||
              post.authorId === myId ||
              shown.has(post.id)
            ) {
              return false;
            }
            shown.add(post.id);
            return true;
          }),
        ),
      };
    },
    [notInterested.data, myId],
  );
  return useInfiniteQuery({
    queryKey: [queryKey.POST, queryKey.GET_RECOMMENDED_POSTS, place],
    queryFn: ({ pageParam }) => listRecommendedPosts(place!, pageParam),
    select: hideHiddenMineAndRepeated,
    // waits for both so neither the hidden posts nor the viewer's own show for a moment, as the related row
    enabled: place !== null && !notInterested.isPending && !myProfile.isPending,
    initialPageParam: undefined as string | undefined,
    // an empty page is the last: a short one may not be, a post deleted since the server found it is left out
    getNextPageParam: (lastPage) => lastPage.at(-1)?.id,
  });
}

// "Not interested" from a card's more button: once it's saved, the post leaves every city's feed and the
// recommendations at once, added to the ids the server sent instead of asking for them again
export function useMarkNotInterested() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: markNotInterested,
    onSuccess: (_, id) =>
      queryClient.setQueryData<string[]>(
        [queryKey.POST, queryKey.GET_NOT_INTERESTED_POSTS],
        (ids = []) => (ids.includes(id) ? ids : [...ids, id]),
      ),
  });
}

// "Report post" from a card's or a page's more button. nothing to refresh: the post stays until the server's check
// deletes it, and the feeds leave it out once they ask again
export function useReportPost() {
  return useMutation({ mutationFn: reportPost });
}

export function useDwellOnPost() {
  return useMutation({ mutationFn: dwellOnPost });
}

// a person's posts on their profile, a page at a time as a city's. writing a post refreshes it too, it's under
// queryKey.POST
export function useInfiniteUserPosts(userId: string) {
  return useInfiniteQuery({
    queryKey: [queryKey.POST, queryKey.GET_USER_POSTS, userId],
    queryFn: ({ pageParam }) => listUserPosts(userId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.length < POST_PAGE_SIZE ? undefined : lastPage.at(-1)?.id,
  });
}

// a post's own page
export function useGetPostDetail(id: string) {
  return useQuery({
    queryKey: [queryKey.POST, queryKey.GET_POST_DETAIL, id],
    queryFn: () => getPostDetail(id),
  });
}

// the row under a post's page, without what the viewer marked "Not interested", as the feeds, nor the viewer's own
// posts: the server sends them too
export function useGetRelatedPosts(id: string, place: Place) {
  const notInterested = useNotInterestedPostIds();
  const myProfile = useMyProfileBrief();
  const myId = myProfile.data?.id;
  const hideHiddenAndMine = useCallback(
    (posts: PostFeedItem[]) => {
      const hidden = new Set(notInterested.data);
      return posts.filter(
        (post) => !hidden.has(post.id) && post.authorId !== myId,
      );
    },
    [notInterested.data, myId],
  );
  return useQuery({
    queryKey: [queryKey.POST, queryKey.GET_RELATED_POSTS, id, place],
    queryFn: () => listRelatedPosts(id, place),
    select: hideHiddenAndMine,
    // waits for both so neither the hidden posts nor the viewer's own show for a moment. a failure to load either
    // shows the row with them rather than none of it
    enabled: !notInterested.isPending && !myProfile.isPending,
  });
}
