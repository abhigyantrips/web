---
title: I Got an E-Ink Keychain Thing
description: And then I re-built its flashing app because it asked for my location.
date: 2026-12-24T15:28:47+05:30
---

About a month ago, I saw the [Kodak SlideTag](https://www.kodak.com/en/consumer/product/accessories/slidetag-keychain-photo-display-and-tracker/) for the first time on [WVFRM](https://www.youtube.com/@Waveform). It's a keychain with a colored e-ink screen on it, that you can change to any picture you like _and_ doubles as a [key finder](https://en.wikipedia.org/wiki/Key_finder), sort of like an AirTag.

![The SlideTag, as shown by Kodak. It comes in a bunch of colors that you get through random blind-boxes.](./images/an-eink-keychain-thing-01.jpg)

I liked how they looked, and immediately wanted one. Consumerism 1, Abhigyan 0. So I got to ordering.

Shipping to India was hella expensive, so I ordered it to a friend's dorm in the US. I'm now at the age where I have "_US wale dost_", friends who're either studying or settled abroad and can bring things for me when they're flying to India. I placed the pre-order on [B&H](https://www.bhphotovideo.com/) and received an enthusiastic order confirmation. And so the wait began.

As December went by, I started second-guessing my purchase.

> It was pretty expensive for just a colored e-ink screen. Was I even going to use it that much? It's taking a long time to deliver, I can see it's still on backorder. Will it reach by the time my friend flies over? Also, will I even use the key finding thing? The battery seems so easily removable, won't someone stealing it just remove it and run?

I took some time away from the contemplation by seeing if there are other, cheaper alternatives to the e-ink tag thing. Which is when I found _this_.

![A "Retro Windows Theme" E-Ink Tag.](./images/an-eink-keychain-thing-02.jpg)

It's from a website called "Shellrus.Com", which I'm not linking to right now because it looks pretty sketchy; the only items it sells are these e-ink tags and sapphire screen protectors. But hey, it had the tag in stock, and could _apparently_ deliver it from China within 20 days.

So I, a cybersecurity engineer by profession, gave my payment details to the site and pulled the trigger. And I, a cybersecurity engineer, am protecting you from a risk I've already taken.

I received a tracking link, thankfully, but it was all in Chinese. After refreshing the translated page for a week, I received an SMS from the Foreign Post Customs Office (or something like that) and finally got a call from India Post yesterday about a package being delivered.

And with that I present to you, the tag I'm now proud of.

![The keychain thing.](./images/an-eink-keychain-thing-03.jpg)

It is, quite honestly, just an e-ink screen and a board encased in 3D-printed resin. I know friends with 3D printers who will scream at me for spending money on this when they could've just done it for me. But hey, you can't stop me from making bad decisions.

This tiny keychain, which is about 4-5mm thick, has no battery or wireless connection at all. It doesn't connect to any networks or have GPS. Instead, it uses NFC signals from your phone to flash an image on the screen really really fast and -- since it's an e-ink screen -- the image will stay there without needing a battery to retain it. Pretty cool, isn't it?

![A demo from the Shellrus website of the screen flashing the image.](./images/an-eink-keychain-thing-05.webp)

The seller has a proprietary app they linked me to for the NFC flashing, but the first install from the Play Store opened a Privacy Policy about consenting access to my,

- Location (in the foreground)
- Bluetooth Devices
- NFC (ofcourse)
- Device Serial Number & Identity
- ...and a list of other things.

Every permission had a justification, but not something I was comfortable with. So I just reverse-engineered the protocols used and vibed[^1] my own version of it, currently called [Pinku](https://github.com/abhigyantrips/Pinku) (Paint + Ink + U? I'm creative that way.)

![A screenshot of the application. I had a little fun with this package called 'flutter95'.](./images/an-eink-keychain-thing-04.jpg)

My keychain is now very very cool, and I'm changing images from time-to-time just for fun. Not much else to say; I imported a fancy e-ink tag from abroad and built my own flashing app for it. Just know that I'll be demo-ing this to people for a while. :)

> **UPDATE:** This post got some comments on [Lobste.rs](https://lobste.rs/s/tb7z1m/i_got_e_ink_keychain_thing) and [Hacker News](https://news.ycombinator.com/item?id=51043904).

> **EDIT:** I've changed [the reference](/blog/an-eink-keychain-thing#paragraph-6) from "Shellrus" to "Shellrus.Com", since someone pointed out me not being specific enough could lead to someone masquerading under the name. I've also since linked to Pinku's GitHub repository.

#### Footnotes

[^1]: I use LLM's for generating code, but basically nothing else. To learn more, you can read [my AI policy](/ai).
