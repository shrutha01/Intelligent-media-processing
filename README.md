# Intelligent Media Processing Pipeline

## Overview

This project implements an asynchronous backend system that processes uploaded vehicle images and detects potential quality or integrity issues.

The system is designed to demonstrate:

- Async job processing
- Queue-based architecture
- Image analysis heuristics
- Structured result generation
- Practical engineering trade-offs
- AI-assisted development workflow

The focus of this solution is engineering clarity, reliability, and system thinking rather than perfect ML accuracy.

---

## Architecture

### High-Level Flow

Client  
↓  
Express API  
↓  
Local File Storage  
↓  
BullMQ (Redis Queue)  
↓  
Worker  
↓  
Image Analysis  
↓  
JSON Database (LowDB)  

---

### Processing Flow

1. User uploads image via `POST /upload`
2. Server:
   - Generates UUID
   - Saves image locally
   - Stores initial metadata
   - Sets status = `pending`
   - Adds job to Redis queue
3. Worker picks up job:
   - Updates status → `processing`
   - Performs image checks
   - Generates structured issue list
   - Stores SHA256 hash
   - Updates status → `completed`
4. Client retrieves results via status/results endpoints

---

## Technologies Used

- **Node.js**
- **Express** – REST API
- **BullMQ** – Asynchronous job queue
- **Redis (Docker)** – Queue backend
- **Sharp** – Image analysis
- **LowDB** – JSON-based persistence
- **Multer** – File upload handling
- **UUID** – Unique ID generation

---

## Implemented Image Checks

This implementation includes four meaningful heuristics:

### 1️⃣ Blur Detection
Uses sharp image statistics to approximate sharpness.
Low mean intensity threshold indicates potential blur.

### 2️⃣ Low-Light Detection
Brightness threshold check to detect dark images.

### 3️⃣ Screenshot Detection
Checks common screen resolutions:
- 1920x1080
- 1366x768
- 1440x900

### 4️⃣ Duplicate Detection
Uses SHA256 hash comparison across stored images.

Each issue returns structured output:
{
type,
severity,
confidence,
message
}

---

## API Endpoints

### Upload Image

POST `/upload`

Form Data:
- key: `image`
- value: file

Response:
{
"id": "uuid",
"status": "pending"
}

---

### Check Processing Status

GET `/status/:id`

Response:
{
"id": "uuid",
"status": "pending | processing | completed | failed"
}

---

### Fetch Analysis Results

GET `/results/:id`

Response:
{
"id": "...",
"filename": "...",
"status": "completed",
"issues": [...],
"hash": "..."
}

---

## Persistence Strategy

For local simplicity and Windows compatibility, this project uses:

- **LowDB (JSON file-based database)**

Trade-off:
- Easier setup
- No native build issues
- Not suitable for production-scale systems

In production, this would be replaced with:
- PostgreSQL
- S3 for image storage
- Separate worker services

---

## Async Design

- Queue: BullMQ
- Backend: Redis
- Worker runs independently from API
- Status transitions:
  - pending
  - processing
  - completed
  - failed

This ensures:
- API remains responsive
- CPU-heavy processing does not block requests
- Horizontal scaling is possible

---

## Running Locally (Windows)

### 1. Install Node.js (LTS recommended)

### 2. Install Docker Desktop

### 3. Start Redis
docker run -d -p 6379:6379 --name redis redis:alpine

### 4. Install Dependencies
npm install
### 5. Start Server
npm run dev
Server runs at:
http://localhost:3000

---
## Sample Images

The `sample-images/` folder contains:

- test1.png – Normal image
- test2.jpg – Low light + blur test
- test3.avif – Duplicate test
- test4.png – Screenshot test

---

## Example Test

Upload image:
curl -X POST -F "image=@test1.png" http://localhost:3000/upload

Check status:
curl http://localhost:3000/status/<id>
Fetch results:
curl http://localhost:3000/results/<id>

---

## Trade-offs & Simplifications

### Intentional Simplifications

- JSON DB instead of PostgreSQL
- Local storage instead of cloud storage
- Heuristic checks instead of ML models
- No authentication layer
- No rate limiting

### Improvements With More Time

- OCR for number plate validation
- Retry mechanism for failed jobs
- Confidence score aggregation
- Structured logging
- Rate limiting
- Metrics & monitoring
- Docker Compose setup
- Unit tests
- Cloud deployment

---

## Scalability Considerations

Current design allows:

- Horizontal worker scaling
- Independent API & worker processes
- Redis-based distributed queue

For production:
- Replace LowDB with PostgreSQL
- Replace local storage with S3
- Containerize services
- Add monitoring and observability

---

## Failure Handling

- Worker wraps processing in try/catch
- On error:
  - status set to `failed`
  - error message stored
- No silent failures

---

## AI Usage Disclosure

AI tools were used strategically during development for:

- Initial system architecture structuring
- Windows-specific debugging
- Refactoring database layer
- Improving error handling
- Writing structured documentation

AI-generated code was:

- Reviewed manually
- Debugged locally
- Adjusted for compatibility issues (Node 24 + native modules)
- Validated through live endpoint testing

Critical architectural decisions were reasoned independently.

---

## Assumptions

- Images are vehicle photos from field agents
- Heuristic detection is acceptable over ML
- Local JSON DB is used for simplicity
- Single-node deployment assumed

---

## Conclusion

This solution emphasizes:

- Async architecture
- Clear processing pipeline
- Practical heuristics
- Clean API design
- Debuggability
- Ownership of trade-offs

The system is intentionally pragmatic and locally runnable while demonstrating strong backend fundamentals.
