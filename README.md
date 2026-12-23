# Vibify

Make your own sections inside a Spotify playlist, like punk, rock and joke, and play just the ones you tick. It's an add-on for the Spotify app on Windows.

![The Vibify bar at the bottom of a playlist, with punk and rock ticked and playing](docs/4-bar.png)

**[Download Vibify for Spotify.zip](https://github.com/churb-dev/vibify/releases/latest)**

## Install

1. Open the zip and double-click **Install Vibify**. Don't run it as administrator.
2. Windows may warn you, because the file came from the internet and isn't signed. It's a plain text file, so you can open it in Notepad first and see everything it does.
3. Read what it's going to do, then type `y`.
4. Open a playlist and look for the Vibify bar at the bottom.

Run it again to update, or type `R` to remove it.

## Use it

1. Press **Make sections** and type a name for each.
2. Tick songs, as many as you like, then press the section they go in. Shift-click ticks a whole run. You can also select songs in Spotify itself, right-click and choose **Sections**.
3. Tick the circle on each section you want to hear, then press play. Anything not ticked is left out. Press a section itself to play only that one.

![Ticking several songs to put in a section](docs/3-sort.png)

## On a phone

Spotify's phone app can't take add-ons, so on a Samsung or other Android phone Vibify is its own small app that tells Spotify what to play. Open **https://churb-dev.github.io/vibify/phone/** on the phone and put it on your home screen. It shows the same sections as your PC, because every section is a playlist in your own Spotify.

- Only the demo works until it's connected to Spotify, which takes a Client ID from the [Spotify developer dashboard](https://developer.spotify.com/dashboard). To run your own copy, put the files on any HTTPS host and your Client ID in `phone/config.js`. It isn't a secret.
- Spotify requires the Client ID's owner to have Premium, and lets them add up to five people.
- Starting music from Vibify needs Premium. Without it, Vibify opens the right songs in Spotify and you press play there.
- Press and hold a song, then slide, to tick a whole run.
- Tested at Samsung screen sizes in Chrome with a pretend Spotify, not yet on a real phone.

## Before you install

- It uses [Spicetify](https://spicetify.app), a free tool that changes the Spotify app. **Spotify doesn't officially allow that**, so it's your choice.
- If you have Spotify from the Microsoft Store, the installer replaces it with the normal version. You sign in again and re-download offline songs. Your playlists are safe.
- A Spotify update can make the bar disappear. Run the installer again.
- It deletes older versions of itself, including old copies of the download in Downloads and on your desktop. Those go to the Recycle Bin.
- Version 3.0 was tested against a practice copy of Spotify 1.3.14 with Spicetify 2.46.7. An earlier version ran in the real app.

## How it works

Each section is a normal playlist in your own library, so it also shows up in Spotify on your phone. Vibify asks Spotify to keep them private. Your original playlist is never changed. Nothing is sent anywhere else, and there's no account.

Other add-ons and themes keep working next to it. If the bar doesn't show up, run the installer again, press Enter to update, then type `O` instead of `y` to turn your other add-ons and theme off. Removing Vibify turns them back on.

If installing fails, the installer makes a file called `Vibify problem.txt`. Read it through, then add it to an [issue](https://github.com/churb-dev/vibify/issues).

## Build it yourself

Needs [Node.js](https://nodejs.org) 22 or newer.

```
node build.mjs
```

That makes `dist/vibify.js` and `dist/Install Vibify.cmd`. `npm test` runs the quick tests. `npm install` and then `npm run test:browser` tries the add-on in Chrome next to badly behaved add-ons and themes.

Vibify isn't made by or connected to Spotify.
