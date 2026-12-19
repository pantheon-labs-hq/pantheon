Made-up answers for the Videos app (plan 58; helper/Pantheon.Videos.psm1). Nothing here is real YouTube data.
With PANTHEON_VIDEOS_SOURCE set to this folder, each request is read from the file Get-PantheonVideosFixtureName names
(long names: the first 40 characters and a hash). A <name>.status file answers with that HTTP status.

YouTube Data API v3 answers, all asked with the made-up key AIzaFAKE-made-up-test-key-000000000000:
- channels?id=UCzzzzzzzzzzzzzzzzzzzz01: "Made-up Builds Channel"; its uploads list has 4 videos (Fixture0001-0004),
  one private video and one bad id that must be left out.
- channels?id=UCBIdHvSAyoud-CNZOVKW2-w (the starter channel's id): "Made-up Studio Channel", 1 video (Fixture0101).
- channels?id=UCzzzzzzzzzzzzzzzzzzzz02: no channel (empty list).
- channels?id=UCzzzzzzzzzzzzzzzzzzzz03: a channel whose uploads list answers 404.
- channels?id=UCzzzzzzzzzzzzzzzzzzzz05: "Made-up Long Channel" (2026-12-18, older videos): its first page (maxResults=25)
  has Fixture0501-0502 and the next page's token MadeUpPage2; that page (maxResults=50) has Fixture0502 again (read
  again, a new title), 0503 and 0504 and the token MadeUpPage3; the last page has Fixture0505 and no token (the end).
- channels?forHandle=@madeupcreator: UCzzzzzzzzzzzzzzzzzzzz04, "Made-up Handle Channel", 1 video (Fixture0401).
- The uploads list of channel 01 asked with the made-up key AIzaFAKE-made-up-refused-key-000000000: 400 (refused key).
- videos?id=Fixture0004,Fixture0003,Fixture0002,Fixture0001 (2026-12-18, the YouTube-like layout): their lengths, views and
  live state: 0004 a 45-second video (999 views), 0003 an upcoming stream, 0002 12:34 long (1,234,567 views), 0001 a
  past stream 1:02:03 long with its views hidden; one bad id left out. Other videos.list requests have no file (404):
  a missing answer is never fatal.
- channels?id=UCBIdHvSAyoud-CNZOVKW2-w,UCzzzzzzzzzzzzzzzzzzzz01,UCzzzzzzzzzzzzzzzzzzzz02 (the weekly pictures read, parts
  brandingSettings, snippet and statistics): channel 01 with its picture, @madeupbuilds, 123,400 subscribers, 321 videos
  and a banner; the studio channel with a picture, a handle and a banner from elsewhere (all refused) and its
  subscribers hidden.
oEmbed answers (https://www.youtube.com/oembed): Fixture0201 (a made-up video), Fixture0202 (401: not embeddable).
