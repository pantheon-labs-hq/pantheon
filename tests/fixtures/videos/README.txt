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
oEmbed answers (https://www.youtube.com/oembed): Fixture0201 (a made-up video), Fixture0202 (401: not embeddable).
