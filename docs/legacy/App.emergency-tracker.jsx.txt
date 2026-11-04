import { useEffect, useState } from "react";
import socket from "./socket";
import AmbulanceMap from "./AmbulanceMap";

import EmergencyTimeline from "./EmergencyTimeline";
import { getToken, saveToken, removeToken } from "./auth";
import { getMyEmergencies, loginPatient } from "./api";

const ACTIVE_STATUSES = [
  "REQUESTED",
  "HOSPITAL_ACCEPTED",
  "AMBULANCE_ASSIGNED",
  "AMBULANCE_DISPATCHED",
  "ARRIVING",
  "PATIENT_PICKED_UP",
  "HOSPITAL_ARRIVED",
];

// Calculate distance between two GeoJSON coordinates.
// Coordinates format: [longitude, latitude]
const calculateDistance = (coord1, coord2) => {
  if (!coord1 || !coord2) {
    return null;
  }

  const [lon1, lat1] = coord1;
  const [lon2, lat2] = coord2;

  const R = 6371; // Earth radius in kilometers

  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) ** 2;

  const c =
    2 * Math.atan2(
      Math.sqrt(a),
      Math.sqrt(1 - a)
    );

  return R * c;
};

function App() {
  const [token, setToken] = useState(getToken());

  const [email, setEmail] = useState("");

  const [password, setPassword] = useState("");

  const [loginLoading, setLoginLoading] =
    useState(false);

  const [loginError, setLoginError] =
    useState("");

  const [connected, setConnected] =
    useState(socket.connected);

  const [location, setLocation] =
    useState(null);

  const [emergency, setEmergency] =
    useState(null);

  const [loading, setLoading] =
    useState(!!token);

  const [error, setError] =
    useState("");

  const handleLogin = async (event) => {
    event.preventDefault();

    try {
      setLoginLoading(true);
      setLoginError("");

      const data = await loginPatient(
        email,
        password
      );

      saveToken(data.token);
      setToken(data.token);
    } catch (err) {
      console.error(
        "❌ Login failed:",
        err
      );

      setLoginError(err.message);
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    socket.disconnect();
    removeToken();

    setToken(null);
    setEmergency(null);
    setLocation(null);
  };

  useEffect(() => {
    if (!token) {
      return;
    }

    const loadEmergency = async () => {
      try {
        setLoading(true);
        setError("");

        const emergencies =
          await getMyEmergencies();

        const activeEmergency =
          emergencies.find((item) =>
            ACTIVE_STATUSES.includes(
              item.status
            )
          );

        if (!activeEmergency) {
          setError(
            "No active emergency found."
          );

          return;
        }

        setEmergency(activeEmergency);
        const savedAmbulanceLocation =
          activeEmergency?.ambulanceId?.currentLocation?.coordinates;

        if (savedAmbulanceLocation) {
          setLocation({
            emergencyId: activeEmergency._id,
            ambulanceId: activeEmergency.ambulanceId._id,
            coordinates: savedAmbulanceLocation,
            updatedAt: activeEmergency.ambulanceId.updatedAt,
          });
        }
        if (socket.connected) {
          socket.emit(
            "join_emergency",
            activeEmergency._id,
            (response) => {
              if (!response?.success) {
                setError(
                  response?.message ||
                  "Could not subscribe to live updates."
                );
                return;
              }

              console.log(
                "🚑 Joined emergency:",
                activeEmergency._id
              );
            }
          );
        }
      } catch (err) {
        console.error(
          "❌ Emergency loading failed:",
          err
        );

        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    const handleConnect = () => {
      console.log(
        "✅ React connected to Socket.IO"
      );

      setConnected(true);

      loadEmergency();
    };

    const handleDisconnect = () => {
      console.log(
        "🔌 React disconnected"
      );

      setConnected(false);
    };

    const handleLocation = (data) => {
      console.log(
        "📍 Ambulance location received:",
        data
      );

      setLocation(data);
    };


    const handleEmergencyStatus = (data) => {
      console.log(
        "🚨 Emergency status received:",
        data
      );

      setEmergency((currentEmergency) => {
        if (
          !currentEmergency ||
          currentEmergency._id !== data.emergencyId
        ) {
          return currentEmergency;
        }

        // The server sends the status plus its step timestamps, so the
        // timeline fills in live without a refetch.
        const changes = { ...data };
        delete changes.emergencyId;

        return {
          ...currentEmergency,
          ...changes,
        };
      });
    };

    const handleConnectError = (err) => {
      console.error(
        "❌ Socket connection rejected:",
        err.message
      );

      setConnected(false);
    };
    socket.on(
      "connect",
      handleConnect
    );

    socket.on(
      "disconnect",
      handleDisconnect
    );

    socket.on(
      "ambulance:location",
      handleLocation
    );
    socket.on(
      "emergency:status",
      handleEmergencyStatus
    );
    socket.on(
      "connect_error",
      handleConnectError
    );

    if (socket.connected) {
      loadEmergency();
    } else {
      socket.connect();
    }

    return () => {
      socket.off(
        "connect_error",
        handleConnectError
      );
      socket.off(
        "connect",
        handleConnect
      );
      socket.off(
        "emergency:status",
        handleEmergencyStatus
      );
      socket.off(
        "disconnect",
        handleDisconnect
      );

      socket.off(
        "ambulance:location",
        handleLocation
      );
    };
  }, [token]);

  // ---------------- LOGIN SCREEN ----------------

  if (!token) {
    return (
      <div
        style={{
          maxWidth: "400px",
          margin: "80px auto",
          fontFamily: "Arial",
        }}
      >
        <h1>🏥 Arogya Mitra</h1>

        <h2>Patient Login</h2>

        <form onSubmit={handleLogin}>
          <div
            style={{
              marginBottom: "15px",
            }}
          >
            <label>Email</label>

            <input
              type="email"
              value={email}
              onChange={(e) =>
                setEmail(e.target.value)
              }
              required
              style={{
                width: "100%",
                padding: "10px",
                marginTop: "5px",
                boxSizing:
                  "border-box",
              }}
            />
          </div>

          <div
            style={{
              marginBottom: "15px",
            }}
          >
            <label>Password</label>

            <input
              type="password"
              value={password}
              onChange={(e) =>
                setPassword(
                  e.target.value
                )
              }
              required
              style={{
                width: "100%",
                padding: "10px",
                marginTop: "5px",
                boxSizing:
                  "border-box",
              }}
            />
          </div>

          {loginError && (
            <p
              style={{
                color: "red",
              }}
            >
              ❌ {loginError}
            </p>
          )}

          <button
            type="submit"
            disabled={loginLoading}
            style={{
              padding: "10px 20px",
              cursor: "pointer",
            }}
          >
            {loginLoading
              ? "Logging in..."
              : "Login"}
          </button>
        </form>
      </div>
    );
  }

  // ---------------- LOADING ----------------

  if (loading) {
    return (
      <h2
        style={{
          padding: "30px",
        }}
      >
        Loading emergency...
      </h2>
    );
  }

  // ---------------- DASHBOARD ----------------

  return (
    <div
      style={{
        padding: "30px",
        fontFamily: "Arial",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent:
            "space-between",
          alignItems: "center",
        }}
      >
        <h1>Arogya Mitra</h1>

        <button
          onClick={handleLogout}
        >
          Logout
        </button>
      </div>

      <h2>
        Socket.IO:{" "}
        {connected
          ? "🟢 Connected"
          : "🔴 Disconnected"}
      </h2>

      {error ? (
        <p>❌ {error}</p>
      ) : (
        <>
          <h3>🚨 Emergency</h3>

          <p>
            <strong>
              Status:
            </strong>{" "}
            {emergency?.status}
          </p>

          <p>
            <strong>
              Emergency ID:
            </strong>{" "}
            {emergency?._id}
          </p>
          <EmergencyTimeline
            emergency={emergency}
          />
          {location ? (
            <>
              <h3>
                🚑 Ambulance Tracking
              </h3>

              <p>
                <strong>
                  Longitude:
                </strong>{" "}
                {location.coordinates[0]}
              </p>

              <p>
                <strong>
                  Latitude:
                </strong>{" "}
                {location.coordinates[1]}
              </p>

              {/* LIVE DISTANCE */}

              {emergency
                ?.patientLocation
                ?.coordinates &&
                location?.coordinates && (
                  <p>
                    <strong>
                      Distance to patient:
                    </strong>{" "}
                    {calculateDistance(
                      location.coordinates,
                      emergency
                        .patientLocation
                        .coordinates
                    ).toFixed(2)}{" "}
                    km
                  </p>
                )}

              <AmbulanceMap
                coordinates={
                  location.coordinates
                }
                patientCoordinates={
                  emergency
                    ?.patientLocation
                    ?.coordinates
                }
              />
            </>
          ) : (
            <p>
              Waiting for ambulance
              location...
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default App;