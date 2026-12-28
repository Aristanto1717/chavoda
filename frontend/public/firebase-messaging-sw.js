importScripts("https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.5/firebase-messaging-compat.js");

let messaging = null;

self.addEventListener("message", (event) => {
  if (event.data?.type !== "FIREBASE_CONFIG") return;
  const app = firebase.apps.length
    ? firebase.app()
    : firebase.initializeApp(event.data.config);
  messaging = firebase.messaging(app);
});

if ("PushManager" in self) {
  messaging = messaging;
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification?.data?.url || "/notifications";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ("focus" in client && "navigate" in client) {
          return client.navigate(url).then((navigated) => navigated?.focus());
        }
      }
      return clients.openWindow(url);
    })
  );
});
