// App entry. The background sync task must be defined before anything else
// so the OS can run it when it starts the app headless (no UI) to sync.
import "./src/health/backgroundSync";
import "expo-router/entry";
