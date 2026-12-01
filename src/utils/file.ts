import { FILE_MAX_BYTES, VIDEO_MAX_SECONDS } from '@/constants';

// what's wrong with the files picked, or null: too big, or a video too long
export async function checkFiles(images: File[], videos: File[]) {
  const tooBig = [...images, ...videos].find(
    (file) => file.size > FILE_MAX_BYTES,
  );
  if (tooBig) {
    return `${tooBig.name} is larger than 1 GB.`;
  }
  // how long each video runs, from its metadata. 0 when the browser can't read it, which lets it through
  const lengths = await Promise.all(
    videos.map(
      (file) =>
        new Promise<number>((resolve) => {
          const video = document.createElement('video');
          const url = URL.createObjectURL(file);
          const done = (seconds: number) => {
            URL.revokeObjectURL(url);
            resolve(seconds);
          };
          video.preload = 'metadata';
          video.onloadedmetadata = () =>
            done(Number.isFinite(video.duration) ? video.duration : 0);
          video.onerror = () => done(0);
          video.src = url;
        }),
    ),
  );
  if (lengths.some((seconds) => seconds > VIDEO_MAX_SECONDS)) {
    return `Videos can be up to ${VIDEO_MAX_SECONDS} seconds long.`;
  }
  return null;
}
