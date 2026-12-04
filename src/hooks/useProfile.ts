import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKey } from '@/constants';
import {
  dwellOnProfile,
  getMyProfileBrief,
  getProfile,
  getProfileBrief,
  getProfileStatus,
  reportProfile,
  saveProfile,
} from '@/api/profile';

export function useProfileStatus() {
  return useQuery({
    queryKey: [queryKey.PROFILE, queryKey.GET_PROFILE_STATUS],
    queryFn: getProfileStatus,
    // asked again on every visit: finishing onboarding changes the answer, and so does another account logging in
    gcTime: 0,
    // the page offers its own retry
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useSaveProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveProfile,
    // the profile's status and brief: having one now, and its name and city
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: [queryKey.PROFILE] }),
  });
}

export function useMyProfileBrief() {
  return useQuery({
    queryKey: [queryKey.PROFILE, queryKey.GET_MY_PROFILE_BRIEF],
    queryFn: getMyProfileBrief,
  });
}

// a person's profile page. saving one's own profile refreshes it too, it's under queryKey.PROFILE. each fetch of
// someone else's counts as a look at them, so coming back to the window doesn't fetch it again
export function useGetProfile(id: string) {
  return useQuery({
    queryKey: [queryKey.PROFILE, queryKey.GET_PROFILE, id],
    queryFn: () => getProfile(id),
    refetchOnWindowFocus: false,
  });
}

// who a chat is with, their name and city. under queryKey.PROFILE too, so a saved name shows
export function useGetProfileBrief(id: string) {
  return useQuery({
    queryKey: [queryKey.PROFILE, queryKey.GET_PROFILE_BRIEF, id],
    queryFn: () => getProfileBrief(id),
  });
}

export function useReportProfile() {
  return useMutation({ mutationFn: reportProfile });
}

export function useDwellOnProfile() {
  return useMutation({ mutationFn: dwellOnProfile });
}
