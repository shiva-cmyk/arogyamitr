
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const http = require('http');
const { Server } = require('socket.io');
const mysql = require('mysql2');
const multer = require('multer');
const { GoogleGenAI } = require('@google/genai');
const fs = require('fs');
const path = require('path');
const htmlPdf = require('html-pdf');

const app = express();
app.use(cors({
    origin: [
        'http://localhost:3000',
        'http://10.10.23.99:3000',
        'http://127.0.0.1:3000',
        'null'
    ],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());

const SECRET_KEY = process.env.SECRET_KEY || 'your_default_secret_key';
let ai = null;
if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here') {
    ai = new GoogleGenAI(process.env.GEMINI_API_KEY);
} else {
    console.warn('⚠️  GEMINI_API_KEY not set. AI features will be disabled.');
}

// --- Multer Configuration ---
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadPath = path.join(__dirname, 'uploads');
        if (!fs.existsSync(uploadPath)) {
            fs.mkdirSync(uploadPath);
        }
        cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + '-' + file.originalname);
    }
});
const upload = multer({ storage: storage });

// --- Database Connection ---
const db = mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
}).promise();

db.connect().then(() => console.log('Database connected!')).catch(err => console.error('Database connection failed:', err.stack));

// --- Middleware ---
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).send({ message: 'No token provided' });

    jwt.verify(token, SECRET_KEY, (err, user) => {
        if (err) return res.status(403).send({ message: 'Invalid token' });
        req.user = user;
        next();
    });
}

// --- CORE ROUTES (omitted for brevity) ---
app.post('/register', async (req, res) => {
    try {
        const { name, email, password, role, phone, latitude, longitude } = req.body;
        const hashedPassword = await bcrypt.hash(password, 10);
        const sql = 'INSERT INTO users (name, email, password, role, phone, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?, ?)';
        await db.query(sql, [name, email, hashedPassword, role, phone, latitude, longitude]);
        res.status(201).send({ message: 'User registered successfully.' });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).send({ message: 'Email already registered.' });
        res.status(500).send({ message: 'Database error during registration.' });
    }
});

app.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const sql = 'SELECT * FROM users WHERE email = ?';
        const [users] = await db.query(sql, [email]);
        if (users.length === 0) return res.status(401).send({ message: 'Invalid credentials.' });
        const user = users[0];
        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) return res.status(401).send({ message: 'Invalid credentials.' });
        // NEW and full of information! ✨
        const token = jwt.sign({ id: user.id, role: user.role, email: user.email }, SECRET_KEY, { expiresIn: '24h' });
        res.send({ message: 'Login successful.', token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
    } catch (err) { res.status(500).send({ message: 'Server error during login.' }); }
});

// --- EMERGENCY ROUTES (omitted for brevity) ---
// In server.js

// Trigger SOS
app.post('/emergency', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'patient') return res.status(403).send({ message: 'Access denied.' });

        const { latitude, longitude, patientName, patientPhone } = req.body;
        const patientId = req.user.id;

        if (!latitude || !longitude || !patientName || !patientPhone) {
            return res.status(400).send({ message: 'Missing required fields.' });
        }

        // First, search for hospitals BEFORE creating the request
        const nearestSql = `
            SELECT id FROM users 
            WHERE role = 'hospital' AND is_active = 1 AND latitude IS NOT NULL AND longitude IS NOT NULL
            ORDER BY (6371 * acos(LEAST(1.0, GREATEST(-1.0, cos(radians(?)) * cos(radians(latitude)) * cos(radians(longitude) - radians(?)) + sin(radians(?)) * sin(radians(latitude)))))) ASC
            LIMIT 5`;
        const [hospitals] = await db.query(nearestSql, [latitude, longitude, latitude]);

        // ✅ THE FIX IS HERE: Check if any hospitals were found. If not, send an error.
        if (hospitals.length === 0) {
            return res.status(404).send({ message: 'SOS failed: No active hospitals found near your location.' });
        }

        // If hospitals were found, now we can create the emergency request
        const sqlReq = `INSERT INTO emergency_requests (patientId, patientName, patientPhone, status, patient_latitude, patient_longitude) VALUES (?, ?, ?, 'pending', ?, ?)`;
        const [result] = await db.query(sqlReq, [patientId, patientName, patientPhone, latitude, longitude]);
        const requestId = result.insertId;

        const emergencyData = {
            id: requestId, patientId, patientName, patientPhone,
            latitude, longitude, status: 'pending', createdAt: new Date().toISOString()
        };

        // Notify the hospitals that were found
        hospitals.forEach(hospital => {
            io.to(`hospital-${hospital.id}`).emit('newEmergencyRequest', emergencyData);
        });

        res.send({ message: 'SOS triggered successfully.', requestId });
    } catch (err) {
        console.error("SOS Processing Error:", err);
        res.status(500).send({ message: 'Failed to process SOS request.' });
    }
});

app.get('/patient/emergency/status', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'patient') return res.status(403).send({ message: 'Access denied.' });
        const sql = `SELECT er.*, h.name AS hospitalName, a.driver_name, a.driver_phone, a.vehicle_number FROM emergency_requests er LEFT JOIN users h ON er.hospitalId = h.id LEFT JOIN ambulances a ON er.ambulanceId = a.id WHERE er.patientId = ? ORDER BY er.created_at DESC LIMIT 1`;
        const [results] = await db.query(sql, [req.user.id]);
        if (results.length === 0) return res.status(404).send({ message: 'No emergency request found.' });
        res.send(results[0]);
    } catch (err) { res.status(500).send({ message: 'Database error.' }); }
});

app.post('/hospital/emergency/acknowledge/:id', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'hospital') return res.status(403).send({ message: 'Access denied.' });
        const emergencyId = req.params.id;
        const hospitalId = req.user.id;
        const [ambulances] = await db.query('SELECT * FROM ambulances WHERE hospitalId = ? AND status = "available" LIMIT 1', [hospitalId]);
        if (ambulances.length === 0) { return res.status(404).send({ message: 'No available ambulances found.' }); }
        const assignedAmbulance = ambulances[0];
        await db.query(`UPDATE emergency_requests SET status = 'acknowledged', hospitalId = ?, ambulanceId = ?, acknowledged_at = NOW() WHERE id = ?`, [hospitalId, assignedAmbulance.id, emergencyId]);
        await db.query('UPDATE ambulances SET status = "on_duty" WHERE id = ?', [assignedAmbulance.id]);
        const [emergency] = await db.query('SELECT patientId FROM emergency_requests WHERE id = ?', [emergencyId]);
        const { patientId } = emergency[0];
        const [hospitalDetails] = await db.query('SELECT name FROM users WHERE id = ?', [hospitalId]);
        io.to(`patient-${patientId}`).emit('ambulanceDispatched', { emergencyId, driver_name: assignedAmbulance.driver_name, driver_phone: assignedAmbulance.driver_phone, vehicle_number: assignedAmbulance.vehicle_number, hospitalName: hospitalDetails[0].name });
        res.send({ message: 'Ambulance dispatched.' });
    } catch (err) { console.error("Acknowledge/Dispatch Error:", err); res.status(500).send({ message: 'Failed to acknowledge emergency.' }); }
});

app.post('/hospital/emergency/cancel/:id', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'hospital') return res.status(403).send({ message: 'Access denied.' });
        const emergencyId = req.params.id;
        const hospitalId = req.user.id;
        const [emergency] = await db.query('SELECT patientId, ambulanceId FROM emergency_requests WHERE id = ? AND hospitalId = ?', [emergencyId, hospitalId]);
        if (emergency.length === 0) { return res.status(404).send({ message: 'Emergency not found or not assigned to this hospital.' }); }
        const { patientId, ambulanceId } = emergency[0];
        if (ambulanceId) { await db.query('UPDATE ambulances SET status = "available" WHERE id = ?', [ambulanceId]); }
        await db.query(`UPDATE emergency_requests SET status = 'pending', hospitalId = NULL, ambulanceId = NULL, acknowledged_at = NULL WHERE id = ?`, [emergencyId]);
        io.to(`patient-${patientId}`).emit('acknowledgementCancelled', { emergencyId });
        res.send({ message: 'Acknowledgement cancelled.' });
    } catch (err) { console.error("Cancel Acknowledgement Error:", err); res.status(500).send({ message: 'Failed to cancel acknowledgement.' }); }
});


async function synthesizeText(text, languageCode) {
    // TTS SIMULATION
    console.log(`TTS SIMULATION: Generating audio for text in ${languageCode}.`);
    return `http://localhost:5000/audio/report-${languageCode}.mp3`;
}

// --- VITAL SIGNS AND SUBMISSION ROUTES ---

app.post('/submit-vitals', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'patient') { return res.status(403).send({ message: 'Access denied.' }); }
        const patientId = req.user.id;
        const { heart_rate, spo2, systolic_bp, diastolic_bp, steps, sleep_hours } = req.body;
        if (!heart_rate) { return res.status(400).send({ message: 'Missing critical vital signs data (heart rate).' }); }
        const sql = `INSERT INTO vitals (userId, heart_rate, spo2, systolic_bp, diastolic_bp, steps, sleep_hours, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`;
        await db.query(sql, [patientId, heart_rate, spo2, systolic_bp, diastolic_bp, steps, sleep_hours]);
        res.send({ message: 'Vitals data submitted successfully.' });
    } catch (err) { console.error("Submit Vitals Error:", err); res.status(500).send({ message: 'Failed to submit vital signs data.' }); }
});

app.get('/vitals', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'patient') { return res.status(403).send({ message: 'Access denied.' }); }
        const patientId = req.user.id;
        const sql = `SELECT * FROM vitals WHERE userId = ? ORDER BY recorded_at DESC`;
        const [results] = await db.query(sql, [patientId]);
        res.send(results);
    } catch (err) { console.error("Vitals Fetch Error:", err); res.status(500).send({ message: 'Failed to fetch vital signs data.' }); }
});

// --- REPORT SUMMARIZATION ROUTES (GEMINI FILE UPLOAD) ---
app.post('/reports/summarize', upload.single('reportFile'), authenticateToken, async (req, res) => {
    let uploadedFile = null;
    let filePath = null;

    try {
        if (req.user.role !== 'patient') return res.status(403).send({ message: 'Access denied.' });

        // Check if AI is properly initialized
        if (!ai) {
            return res.status(500).send({
                message: 'AI service not available. Please configure GEMINI_API_KEY in environment variables.'
            });
        }

        // FIX: Only destructure fields expected from the multipart/form-data body
        const { targetLanguages, userQuery } = req.body;
        const targetLangsArray = targetLanguages ? targetLanguages.split(',') : [];

        // 🛑 VALIDATION: Must have a file uploaded.
        if (!req.file) {
            return res.status(400).send({ message: 'No document file was uploaded for analysis.' });
        }

        filePath = path.join(__dirname, 'uploads', req.file.filename);
        const mimeType = req.file.mimetype;

        // 1. Upload file to the Gemini API (File API)
        uploadedFile = await ai.files.upload({
            file: filePath,
            mimeType: mimeType
        });

        console.log(`Gemini File uploaded successfully: ${uploadedFile.name}`);

        const finalQuery = userQuery || "Summarize the key health findings and provide simple advice.";
        const targetLangsString = targetLangsArray.length > 0 ? targetLangsArray.join(' and ') : 'Hindi and Spanish';


        const prompt = `
            You are a medical reporting AI. Analyze the document provided, focusing on key findings, diagnoses, and treatments.
            
            **User's Question/Request:** "${finalQuery}"
            
            **Instructions:**
            1. Answer the User's question based on the document's content.
            2. Generate a comprehensive report/summary in **English**.
            3. **Translate** the entire final report into ${targetLangsString}.
            4. Use clear Markdown headings (e.g., **English Report:**, **Hindi Report:**).
        `;

        // 2. Generate content using the uploaded file reference
        // FIX: Corrected the Gemini API call method and structure
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: [
                prompt,
                uploadedFile
            ]
        });

        const summaryText = response.response.text;

        const audioReports = {};
        audioReports['en'] = await synthesizeText(summaryText.substring(0, 500), 'en-US');

        res.send({
            message: 'Summary and audio generated successfully.',
            summary: summaryText,
            audioReports
        });

    } catch (err) {
        console.error("Summarization Error:", err);

        let errorMessage = 'AI Service Failed. ';
        if (err.message.includes('API key')) {
            errorMessage += 'Invalid or missing Gemini API key.';
        } else if (err.message.includes('quota')) {
            errorMessage += 'API quota exceeded.';
        } else if (err.message.includes('network') || err.message.includes('ECONNREFUSED')) {
            errorMessage += 'Network connectivity issue.';
        } else {
            errorMessage += 'Check backend console for detailed error information.';
        }

        res.status(500).send({ message: errorMessage });
    } finally {
        // 3. Clean up: Delete local file and Gemini file (if upload was successful)
        if (filePath && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
            console.log("Local file deleted.");
        }
        if (uploadedFile) {
            try {
                await ai.files.delete({ name: uploadedFile.name });
                console.log(`Gemini file deleted: ${uploadedFile.name}`);
            } catch (e) {
                console.warn(`Failed to delete Gemini file ${uploadedFile.name}:`, e.message);
            }
        }
    }
});


app.get('/reports/download-pdf', authenticateToken, async (req, res) => {
    const summaryText = req.query.text || "Summary text missing.";

    const htmlContent = `
        <h1 style="color: blue;">ArogyaMitra Health Report</h1>
        <p>Generated on: ${new Date().toLocaleString()}</p>
        <hr>
        <pre>${summaryText}</pre>
    `;

    htmlPdf.create(htmlContent, { format: 'A4' }).toStream((err, stream) => {
        if (err) {
            console.error("PDF Generation Error:", err);
            return res.status(500).send("Error generating PDF.");
        }
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename=Health_Report.pdf');
        stream.pipe(res);
    });
});


// --- HOSPITAL ROUTES: Fetching new and acknowledged requests for the hospital ---
// --- HOSPITAL ROUTES: Fetching new and acknowledged requests for the hospital ---
// --- HOSPITAL ROUTES: Fetching new and acknowledged requests for the hospital ---
app.get('/hospital/emergencies', authenticateToken, async (req, res) => {
    try {
        // 1. Authorization
        if (req.user.role !== 'hospital') {
            return res.status(403).send({ message: 'Access denied. Must be a hospital account.' });
        }

        const hospitalId = req.user.id;

        // 2. ✅ FIXED: Query for Pending requests WITH A JOIN
        // This joins with the 'users' table to get the patient's name and phone.
        const pendingSql = `
            SELECT 
                er.id, er.patientId, er.status,
                er.patient_latitude, er.patient_longitude, er.created_at, 
                u.name AS patientName, 
                u.phone AS patientPhone
            FROM emergency_requests er
            JOIN users u ON er.patientId = u.id
            WHERE er.status = 'pending'
            ORDER BY er.created_at DESC`;

        const [pendingRequests] = await db.query(pendingSql);

        // 3. ✅ FIXED: Query for Acknowledged requests WITH A JOIN
        const acknowledgedSql = `
            SELECT 
                er.*, 
                u.name AS patientName, 
                u.phone AS patientPhone, 
                a.driver_name, a.driver_phone, a.vehicle_number
            FROM emergency_requests er
            JOIN users u ON er.patientId = u.id
            LEFT JOIN ambulances a ON er.ambulanceId = a.id
            WHERE er.hospitalId = ? AND er.status IN ('acknowledged', 'on_route', 'arrived')
            ORDER BY er.created_at DESC`;

        const [acknowledgedRequests] = await db.query(acknowledgedSql, [hospitalId]);

        // 4. Send combined response
        res.send({
            pending: pendingRequests,
            acknowledged: acknowledgedRequests
        });

    } catch (err) {
        console.error("Fetch Hospital Emergencies Error:", err);
        res.status(500).send({ message: 'Failed to fetch emergency requests.' });
    }
});



// In server.js, after your other routes

app.get('/doctor/appointments', authenticateToken, async (req, res) => {
    try {
        // Authorization: Only doctors can access this
        if (req.user.role !== 'doctor') {
            return res.status(403).send({ message: 'Access denied.' });
        }

        const doctorId = req.user.id;

        const sql = `
            SELECT 
                a.id as appointmentId,
                p.id as patientId,
                p.name as patientName,
                p.phone as patientPhone,
                p.email as patientEmail,
                a.appointment_date,
                a.status
            FROM appointments a
            JOIN users p ON a.patientId = p.id
            WHERE a.doctorId = ? AND a.status = 'scheduled'
            ORDER BY a.appointment_date ASC
        `;

        const [appointments] = await db.query(sql, [doctorId]);
        res.send(appointments);

    } catch (err) {
        console.error("Fetch Doctor Appointments Error:", err);
        res.status(500).send({ message: 'Failed to fetch appointments.' });
    }
});


// In server.js

app.get('/doctor/patient/:patientId', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'doctor') {
            return res.status(403).send({ message: 'Access denied.' });
        }

        const { patientId } = req.params;

        // Fetch patient's basic details
        const [userResult] = await db.query('SELECT id, name, email, phone FROM users WHERE id = ?', [patientId]);
        if (userResult.length === 0) {
            return res.status(404).send({ message: 'Patient not found.' });
        }

        // Fetch patient's vitals history
        const [vitals] = await db.query('SELECT * FROM vitals WHERE userId = ? ORDER BY recorded_at DESC LIMIT 20', [patientId]);

        // (Future) Fetch patient's report summaries
        // const [reports] = await db.query('SELECT * FROM reports WHERE userId = ?', [patientId]);

        res.send({
            details: userResult[0],
            vitals: vitals,
            // reports: reports 
        });

    } catch (err) {
        console.error("Fetch Patient Profile Error:", err);
        res.status(500).send({ message: 'Failed to fetch patient profile.' });
    }
});

// In server.js

// In server.js

// Add this route along with your other app.get() or app.post() routes

app.get('/doctors/available', authenticateToken, async (req, res) => {
    try {
        // Any logged-in user can see the list of doctors!
        const sql = `
            SELECT id, name, specialization 
            FROM users 
            WHERE role = 'doctor' AND is_active = 1
        `;

        const [doctors] = await db.query(sql);
        res.send(doctors);
        console.log('✅ Successfully sent list of available doctors!'); // Add a success log!

    } catch (err) {
        console.error("❌ Fetch Available Doctors Error:", err);
        res.status(500).send({ message: 'Failed to fetch doctors.' });
    }
});

// In server.js

app.post('/appointments/book', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'patient') return res.status(403).send({ message: 'Only patients can book appointments.' });
        const { doctorId, appointment_date } = req.body;
        if (!doctorId || !appointment_date) return res.status(400).send({ message: 'Doctor ID and date are required.' });

        const sql = `INSERT INTO appointments (patientId, doctorId, appointment_date, status) VALUES (?, ?, ?, 'pending')`;
        await db.query(sql, [req.user.id, doctorId, appointment_date]);

        res.status(201).send({ message: 'Appointment requested successfully! Waiting for doctor\'s confirmation.' });
    } catch (err) {
        console.error("Book Appointment Error:", err);
        res.status(500).send({ message: 'Failed to request appointment.' });
    }
});




app.get('/doctor/appointments/scheduled', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'doctor') return res.status(403).send({ message: 'Access denied.' });
        const sql = `
            SELECT a.id as appointmentId, p.id as patientId, p.name as patientName, p.phone as patientPhone, a.appointment_date
            FROM appointments a JOIN users p ON a.patientId = p.id
            WHERE a.doctorId = ? AND a.status = 'scheduled'
            ORDER BY a.appointment_date ASC`;
        const [appointments] = await db.query(sql, [req.user.id]);
        res.send(appointments);
    } catch (err) {
        res.status(500).send({ message: 'Failed to fetch scheduled appointments.' });
    }
});




app.get('/doctor/appointments/pending', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'doctor') return res.status(403).send({ message: 'Access denied.' });
        const sql = `
            SELECT a.id as appointmentId, p.name as patientName, a.appointment_date
            FROM appointments a JOIN users p ON a.patientId = p.id
            WHERE a.doctorId = ? AND a.status = 'pending'
            ORDER BY a.created_at ASC`;
        const [requests] = await db.query(sql, [req.user.id]);
        res.send(requests);
    } catch (err) {
        res.status(500).send({ message: 'Failed to fetch pending requests.' });
    }
});




app.post('/doctor/appointments/:id/status', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'doctor') return res.status(403).send({ message: 'Access denied.' });
        const { status } = req.body; // Expecting 'scheduled' or 'rejected'
        const { id } = req.params;

        if (!['scheduled', 'rejected'].includes(status)) {
            return res.status(400).send({ message: 'Invalid status update.' });
        }

        const sql = `UPDATE appointments SET status = ? WHERE id = ? AND doctorId = ?`;
        await db.query(sql, [status, id, req.user.id]);

        res.send({ message: `Appointment has been ${status === 'scheduled' ? 'accepted' : 'rejected'}.` });
    } catch (err) {
        res.status(500).send({ message: 'Failed to update appointment status.' });
    }
});



app.get('/patient/appointments', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'patient') return res.status(403).send({ message: 'Access denied.' });
        const sql = `
            SELECT a.id, a.appointment_date, a.status, d.name as doctorName, d.specialization
            FROM appointments a JOIN users d ON a.doctorId = d.id
            WHERE a.patientId = ?
            ORDER BY a.appointment_date DESC`;
        const [myAppointments] = await db.query(sql, [req.user.id]);
        res.send(myAppointments);
    } catch (err) {
        res.status(500).send({ message: 'Failed to fetch your appointments.' });
    }
});


app.delete('/patient/appointments/:id', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'patient') return res.status(403).send({ message: 'Access denied.' });
        const sql = `DELETE FROM appointments WHERE id = ? AND patientId = ?`;
        await db.query(sql, [req.params.id, req.user.id]);
        res.send({ message: 'Appointment cancelled successfully.' });
    } catch (err) {
        res.status(500).send({ message: 'Failed to cancel appointment.' });
    }
});



// server.js - ADD THIS NEW SECTION

// =================================================================
// ✨ TWILIO COMMUNICATION HUB ROUTES ✨
// =================================================================

const twilio = require('twilio');
const AccessToken = twilio.jwt.AccessToken;
const { VideoGrant, ChatGrant } = AccessToken;

// In server.js, replace your existing '/twilio/token' route with this one:

app.get('/twilio/token', authenticateToken, (req, res) => {
    try {
        const identity = req.user.email;
        if (!identity) {
            return res.status(400).send({ message: 'User identity could not be determined.' });
        }

        // 🚨 ENHANCED DEBUGGING 🚨
        console.log("🔍 ENHANCED DEBUGGING - TOKEN GENERATION");

        // Hardcoded exact values from your screenshots
        const ACCOUNT_SID = "ACCe271161665293298506502057709895";
        const API_KEY_SID = "SKf681448c3db99a7996747dc7ab1e08a3";
        const API_KEY_SECRET = "d0lBlDg8SZaGUr44TEWlbXQlaCXBfTCj";

        console.log("📋 USING THESE EXACT VALUES:");
        console.log("Account SID:", ACCOUNT_SID);
        console.log("API Key SID:", API_KEY_SID);
        console.log("API Key Secret Length:", API_KEY_SECRET.length);
        console.log("API Key Secret (first/last 5):", API_KEY_SECRET.substring(0, 5) + "..." + API_KEY_SECRET.slice(-5));
        console.log("Identity:", identity);

        // Create the token
        const token = new AccessToken(ACCOUNT_SID, API_KEY_SID, API_KEY_SECRET, {
            identity: identity
        });

        const videoGrant = new VideoGrant();
        token.addGrant(videoGrant);

        // Generate the JWT token
        const jwtToken = token.toJwt();

        console.log("✅ TOKEN GENERATED SUCCESSFULLY");
        console.log("Token length:", jwtToken.length);
        console.log("Token (first 100 chars):", jwtToken.substring(0, 100) + "...");

        res.send({
            identity: identity,
            token: jwtToken,
            debug: {
                accountSid: ACCOUNT_SID,
                apiKeySid: API_KEY_SID,
                secretLength: API_KEY_SECRET.length
            }
        });

    } catch (error) {
        console.error("❌ FAILED TO GENERATE TOKEN:", error);
        console.error("Error details:", error.message);
        res.status(500).send({
            message: 'Failed to generate communication token.',
            error: error.message
        });
    }
});

// --- Your other routes like /contacts are perfect ---
// ... (app.get('/contacts', ...)) ...

// --- Your SOCKET.IO and SERVER LISTEN logic is perfect ---
// ... (const server = http.createServer(app), etc.) ...
// A new endpoint for a user to get their list of contacts
// For a patient, it's all doctors. For a doctor, it's their scheduled patients.
app.get('/contacts', authenticateToken, async (req, res) => {
    try {
        let contacts = [];
        if (req.user.role === 'patient') {
            // Patient sees all available doctors
            const [doctors] = await db.query("SELECT id, name, email, specialization FROM users WHERE role = 'doctor' AND is_active = 1");
            contacts = doctors;
        } else if (req.user.role === 'doctor') {
            // Doctor sees patients they have a scheduled appointment with
            const [patients] = await db.query(`
                SELECT DISTINCT u.id, u.name, u.email 
                FROM users u
                JOIN appointments a ON u.id = a.patientId
                WHERE a.doctorId = ? AND a.status = 'scheduled'
            `, [req.user.id]);
            contacts = patients;
        }
        res.send(contacts);
    } catch (error) {
        console.error("❌ Failed to fetch contacts:", error);
        res.status(500).send({ message: 'Failed to fetch contacts.' });
    }
});

// --- SOCKET.IO LOGIC ---
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: [
            "http://localhost:3000",
            "http://10.10.23.99:3000",
            "http://127.0.0.1:3000",
            'null'
        ],
        credentials: true
    }
});



// In server.js

const twilioClient = twilio(process.env.TWILIO_API_KEY_SID, process.env.TWILIO_API_KEY_SECRET, {
    accountSid: process.env.TWILIO_ACCOUNT_SID
});

app.post('/twilio/chat/conversation', authenticateToken, async (req, res) => {
    try {
        const { targetUserEmail } = req.body;
        const currentUserEmail = req.user.email;

        // A unique name for the conversation between these two users
        const uniqueName = [currentUserEmail, targetUserEmail].sort().join('_');

        let conversation;
        try {
            // Try to fetch an existing conversation
            conversation = await twilioClient.conversations.v1.conversations(uniqueName).fetch();
        } catch (e) {
            // If it doesn't exist, create it
            if (e.code === 20404) {
                conversation = await twilioClient.conversations.v1.conversations.create({ uniqueName: uniqueName, friendlyName: `Chat between ${currentUserEmail} and ${targetUserEmail}` });

                // Add both participants to the new conversation
                await twilioClient.conversations.v1.conversations(conversation.sid).participants.create({ identity: currentUserEmail });
                await twilioClient.conversations.v1.conversations(conversation.sid).participants.create({ identity: targetUserEmail });
            } else {
                throw e; // Re-throw other errors
            }
        }

        res.send({ conversationSid: conversation.sid });

    } catch (error) {
        console.error("❌ Failed to create/get conversation:", error);
        res.status(500).send({ message: 'Failed to initialize chat.' });
    }
});
// In server.js - REPLACE your existing io.on('connection', ...)

io.on('connection', (socket) => {
    // A user joins a room named after their own unique email address.
    // This allows us to send a notification directly to them!
    socket.on('joinRoom', (userEmail) => {
        socket.join(userEmail);
        console.log(`✅ User with email ${userEmail} joined their personal socket room.`);
    });

    // When a caller starts a call
    socket.on('outgoing:call', (data) => {
        const { caller, callee, roomName } = data;
        console.log(`📞 Outgoing call from ${caller.email} to ${callee.email}`);

        // Forward the call notification directly to the callee's personal room
        io.to(callee.email).emit('incoming:call', {
            caller: caller,
            roomName: roomName,
        });
    });

    // --- Keep your existing ambulance logic ---
    socket.on('joinHospitalRoom', (hospitalId) => socket.join(`hospital-${hospitalId}`));
    socket.on('joinPatientRoom', (patientId) => socket.join(`patient-${patientId}`));
    socket.on('ambulanceLocationUpdate', (data) => {
        console.log(`🚑 Received location update for patientId: ${data.patientId}`);
        if (data.patientId) {
            io.to(`patient-${data.patientId}`).emit('ambulanceLocationUpdated', data);
        }
    });
});
// --- Start Server ---
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server & Socket.IO running on http://localhost:${PORT}`));