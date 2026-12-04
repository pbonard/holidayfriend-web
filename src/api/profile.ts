import { axiosInstance } from '@/api/axios';
import type { IdInterface } from '@/types/common';
import type {
  Profile,
  ProfileBrief,
  ProfileFormValue,
  PublicProfileBrief,
} from '@/types/profile';

// the server's own 404 body. matched exactly because a missing route is a 404 too, and that must not send someone to onboarding
export const PROFILE_NOT_FOUND = 'Profile not found';

export async function getProfileStatus(): Promise<{ hasProfile: boolean }> {
  try {
    await axiosInstance.get('/api/profile/brief/my');
    return { hasProfile: true };
  } catch (error) {
    if (error instanceof Error && error.message === PROFILE_NOT_FOUND) {
      return { hasProfile: false };
    }
    throw error;
  }
}

export async function saveProfile(profile: ProfileFormValue): Promise<void> {
  await axiosInstance.put('/api/profile', profile);
}

export async function getMyProfileBrief(): Promise<ProfileBrief> {
  const { data } = await axiosInstance.get('/api/profile/brief/my');
  return data;
}

// a person's profile page. the server counts someone else's as a look at them, so only the page asks for it. one who
// has none (or never had) is the error PROFILE_NOT_FOUND
export async function getProfile(id: string): Promise<Profile> {
  const { data } = await axiosInstance.get('/api/profile', {
    params: { id },
  });
  return data;
}

// a person's name and city, for the chats: reading it counts for nothing, unlike their page. one who has none (or
// never had) is the error PROFILE_NOT_FOUND
export async function getProfileBrief(id: string): Promise<PublicProfileBrief> {
  const { data } = await axiosInstance.get('/api/profile/brief', {
    params: { id },
  });
  return data;
}

// the viewer stayed on someone's profile page 20 seconds: their taste moves toward them more than a look does
export async function dwellOnProfile(id: string): Promise<void> {
  const request: IdInterface = { id };
  await axiosInstance.post('/api/profile/dwell', request);
}

export async function reportProfile(id: string): Promise<void> {
  const request: IdInterface = { id };
  await axiosInstance.post('/api/profile/report', request);
}
