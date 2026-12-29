-- Messenger videos are saved now (_shared/messengerAttachmentArchive.ts). The bucket took 10 MB at most; a phone video is about
-- 10 MB a minute. Photos and files keep their own 10 MB limit in the code.
update storage.buckets set file_size_limit = 26214400 where id = 'messenger-attachments';
