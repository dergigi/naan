# Why NAAN exists

If we shut down naan.dergigi.com tomorrow, what happens to the page you saved yesterday?

You should still be able to read it. If you shared it, someone who has never heard of us should be able to find a copy and check that it’s the one you shared. And you should be able to save the next page without waiting for us to come back.

That’s the design goal of NAAN, the Nostr Autonomous Archiving Node. No single operator should have to stay around for the archive to work. That includes us.

## What we learned from the Wayback Machine

The Internet Archive has saved an enormous amount of the web that would otherwise be gone. Every time we replace a dead link with a Wayback Machine link, we’re counting on the Internet Archive to outlive the site that published the page. For a lot of the web, it already has.

In October 2024, after an outage, the Wayback Machine [came back in read-only mode](https://www.tomshardware.com/tech-industry/internet-archive-is-back-up-in-a-provisional-read-only-state-since-cyberattack). You could look up old pages again, but Save Page Now was still unavailable. If a page was about to disappear that afternoon, you needed another way to save it.

What worries us is how much of that responsibility falls on one organization. We’d like the person who cares enough to save a page to be able to take on some of that work. A writer with a laptop might only have room for the pages cited in one book. For the reader trying to follow a footnote ten years later, those are exactly the pages that matter.

## Start with a file you can keep

Our first choice for a web page is a single HTML file. You can open it in a browser with the network disconnected. You can put it on a USB stick, send it to a friend or keep it next to the manuscript that cites it. You can uninstall NAAN.

This choice has costs. A page that fetches its text with JavaScript might save as an empty shell. A perfectly preserved cookie banner can cover the entire article. We want the viewer to help you read what’s there while keeping the original file intact. If the text never made it into the file, the viewer can’t recover it.

Saving a page on your own computer should be the easiest thing to do. Sharing it is a separate decision. A URL alone can give away what you’re reading or contain a private token.

## How a public capture survives

Say you find a page worth saving and send a 📚 reaction to its URL. You don’t have to know who’s running an archiving node. You publish the request on Nostr. Any node that sees it can decide whether to take it on. You can run one just for your own requests, or help archive pages for people you follow. A relay accepting the request doesn’t mean anyone has saved the page yet.

The node that saves it can put the same file on several **Blossom servers**. The file’s SHA-256 hash stays the same wherever it lives. If a server disappears, anyone who kept the file can put those exact bytes back online. Fetching the original URL again might get you a different article, or a 404.

How do you find the file if all you remember is the URL? The node signs a **receipt** that names the URL, the file hash and the mirrors, and publishes it to **Nostr relays**. A viewer can ask several relays for receipts and build a timeline from the replies. Two viewers may find different captures. If your search comes up empty, another relay may still have the receipt.

The signature tells you which key made the claim. The hash lets you check the file against it. Neither proves what the website showed every visitor that day. Two independent nodes can see different versions of the same page. We want to keep both.

Anyone can [run a viewer locally](README.md#run-the-viewer-from-source) or [publish it as an nsite](README.md#host-a-viewer-as-an-nsite). An nsite lets other people serve the viewer through their own gateways. The browser asks relays for receipts and downloads files from mirrors directly, so running a viewer doesn’t require access to our database or a copy of the whole archive.

We prefer existing protocols for the same reason. Someone writing a different viewer can use ordinary Nostr clients and Blossom tools. They don’t need an API key from us.

If our domain expires, a link to it will break. You can take the receipt ID from the broken link and put it after `#/archive/` on another nsite viewer. As long as that viewer can reach a relay with the receipt and a working mirror, you can read the page.

## Where we can still lose a page

Three mirrors run by the same person on the same machine can disappear with a single unpaid bill. A hundred nodes using the same two servers share much of the same risk. That’s a reason to choose servers run by different people, and to make those choices easy to change.

There’s a quieter failure, too. The file can survive on somebody’s disk long after the last relay drops the receipt that connects it to the URL. Or every relay can have the receipt while the last copy of the file is gone. Preserving a public archive takes people willing to keep both, and enough overlap between their relays for readers to find them.

When we consider a change, we should try running without the service it depends on. Suppose the node that signed a receipt is gone and the first mirror has stopped answering. Can a reader still get the same file? If a reader has the only copy left, can they make it easy for the next person to find, without asking us for a key or a database export?
