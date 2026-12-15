/* Service worker de l'emploi du temps Kerro Air.
   Rôle : permettre l'ouverture hors ligne de la page (cache de l'appli).
   L'état des cases, lui, n'est jamais servi depuis le cache : les appels
   vers Google Apps Script passent toujours par le réseau (la page gère
   elle-même le repli localStorage quand il n'y a pas de connexion).
   Incrémenter CACHE_VERSION à chaque mise à jour de la page pour que
   les téléphones récupèrent la nouvelle version automatiquement. */
"use strict";

var CACHE_VERSION = "emploi-du-temps-v2";
var APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      return cache.addAll(APP_SHELL);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE_VERSION ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return; // POST Apps Script : réseau direct

  var url = new URL(req.url);
  // État Apps Script (et tout ce qui n'est pas notre propre site) :
  // réseau d'abord, jamais de cache, pour ne pas resservir un état périmé.
  if (url.origin !== self.location.origin) return;

  // Navigation (ouverture de la page) : réseau d'abord pour avoir la
  // dernière version, repli sur la copie en cache si hors ligne.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE_VERSION).then(function (cache) { cache.put("./index.html", copy); });
        return res;
      }).catch(function () {
        return caches.match("./index.html");
      })
    );
    return;
  }

  // Ressources de l'appli (icônes, manifest) : cache d'abord, réseau sinon.
  event.respondWith(
    caches.match(req).then(function (cached) {
      return cached || fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE_VERSION).then(function (cache) { cache.put(req, copy); });
        return res;
      });
    })
  );
});
