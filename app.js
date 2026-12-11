// Import Firebase SDKs
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, addDoc, setDoc, getDoc, onSnapshot, query, orderBy, deleteDoc, doc, serverTimestamp, Bytes } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getStorage, ref, deleteObject } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-storage.js";
import { getAuth, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";

// --- CONFIGURATION ---
// TODO: Replace with your Firebase Project Configuration
const firebaseConfig = {
    apiKey: "AIzaSyArAymckNzsTVKORI7OptbwYeneCFY_8a8",
    authDomain: "sharefile-df9e9.firebaseapp.com",
    projectId: "sharefile-df9e9",
    storageBucket: "sharefile-df9e9.firebasestorage.app", // Replace with your Firebase Storage Bucket
    messagingSenderId: "330167010298",
    appId: "1:330167010298:web:cbca81d9e89ddbaa7c1a43",
    measurementId: "G-G8M3GRFGTC"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const storage = getStorage(app);
const auth = getAuth(app);
const sharesCollection = collection(db, "shares");

// Files are stored inside Firestore (Firebase Storage is not enabled on this project).
// Each file is split into binary chunks saved as docs "<fileId>_chunk_<i>" in the "shares"
// collection. Chunk docs have no "timestamp" field, so the feed query (orderBy timestamp) skips them.
const MAX_FILE_SIZE = 5 * 1024 * 1024;   // 5 MB per file
const CHUNK_SIZE = 900 * 1024;           // keep each doc under Firestore's 1 MiB limit
const chunkId = (fileId, i) => `${fileId}_chunk_${i}`;
const blobUrlCache = new Map();          // fileId -> object URL (avoid refetching on every snapshot)

// --- UI ELEMENTS ---
const fileUploadArea = document.getElementById('file-upload-area');
const textUploadArea = document.getElementById('text-upload-area');
const fileInput = document.getElementById('fileElement');
const textInput = document.getElementById('textElement');
const uploadBtn = document.getElementById('uploadBtn');
const uploadProgress = document.getElementById('uploadProgress');
const progressBar = uploadProgress.querySelector('.fill');
const feedContainer = document.getElementById('feed');
const dropZone = document.getElementById('drop-zone');
const dropLabel = document.getElementById('drop-label');
const defaultDropLabel = dropLabel.innerHTML;
const showSelectedFile = (name) => {
    dropLabel.innerHTML = `<i class="fa-solid fa-check-circle" style="color: #22c55e"></i><p>${escapeHtml(name)}</p>`;
};

let currentTab = 'file';

// --- FUNCTIONS ---

window.switchTab = (tab) => {
    currentTab = tab;
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    event.currentTarget.classList.add('active');

    if (tab === 'file') {
        fileUploadArea.classList.remove('hidden');
        textUploadArea.classList.add('hidden');
    } else {
        fileUploadArea.classList.add('hidden');
        textUploadArea.classList.remove('hidden');
    }
};

// File Selection
dropZone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
        showSelectedFile(fileInput.files[0].name);
    }
});

// Drag and Drop
dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
        fileInput.files = e.dataTransfer.files;
        showSelectedFile(fileInput.files[0].name);
    }
});

// Upload Logic
uploadBtn.addEventListener('click', () => { // Remove async here, handled in callbacks
    if (uploadBtn.disabled) return;

    uploadBtn.disabled = true;
    uploadProgress.classList.remove('hidden');
    progressBar.style.width = '0%'; // Start at 0

    if (currentTab === 'file') {
        const file = fileInput.files[0];
        if (!file) {
            alert("Please select a file.");
            resetUploadUI();
            return;
        }

        if (file.size > MAX_FILE_SIZE) {
            alert(`File is too large (${(file.size / 1048576).toFixed(1)} MB). Maximum is 5 MB.`);
            resetUploadUI();
            return;
        }

        uploadFileToFirestore(file)
            .then(() => finishUpload("File uploaded successfully!"))
            .catch((error) => {
                console.error("Upload failed:", error);
                let msg = "Upload failed: " + error.message;
                if (error.code === 'permission-denied') {
                    msg = "Permission Denied: Firestore Rules must allow create on shares/{docId}.";
                }
                alert(msg);
                resetUploadUI();
            });

    } else {
        // Text Upload (Keep as async/await since it's fast)
        (async () => {
            try {
                const text = textInput.value.trim();
                if (!text) throw new Error("Please enter some text.");

                progressBar.style.width = '50%'; // Fake progress for text
                await addDoc(sharesCollection, {
                    type: 'text',
                    content: text,
                    timestamp: serverTimestamp()
                });
                progressBar.style.width = '100%';

                finishUpload("Text shared successfully!");
            } catch (error) {
                console.error(error);
                alert(error.message);
                resetUploadUI();
            }
        })();
    }
});

function setProgress(percent) {
    progressBar.style.width = percent + '%';
    progressBar.innerText = Math.round(percent) + '%';
    progressBar.style.textAlign = 'center';
    progressBar.style.color = 'white';
}

// Upload: write all chunks first, then the visible metadata doc last,
// so a failed upload never leaves a broken item in the feed.
async function uploadFileToFirestore(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const chunkCount = Math.max(1, Math.ceil(bytes.length / CHUNK_SIZE));
    const metaRef = doc(sharesCollection); // pre-generate the id
    const fileId = metaRef.id;

    for (let i = 0; i < chunkCount; i++) {
        const part = bytes.subarray(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        await setDoc(doc(db, "shares", chunkId(fileId, i)), {
            type: 'chunk',
            parent: fileId,
            index: i,
            data: Bytes.fromUint8Array(part)
        });
        setProgress(((i + 1) / (chunkCount + 1)) * 100);
    }

    await setDoc(metaRef, {
        type: file.type.startsWith('image/') ? 'image' : 'file',
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        chunkCount,
        storage: 'firestore',
        timestamp: serverTimestamp()
    });
}

// Download: read the chunks back and rebuild the file as a Blob URL
async function getFileUrl(fileId, data) {
    if (blobUrlCache.has(fileId)) return blobUrlCache.get(fileId);
    const parts = [];
    for (let i = 0; i < data.chunkCount; i++) {
        const snap = await getDoc(doc(db, "shares", chunkId(fileId, i)));
        if (!snap.exists()) throw new Error("File data is missing.");
        parts.push(snap.data().data.toUint8Array());
    }
    const url = URL.createObjectURL(new Blob(parts, { type: data.mimeType }));
    blobUrlCache.set(fileId, url);
    return url;
}

window.downloadShare = async (fileId, el) => {
    const data = shareMeta.get(fileId);
    if (!data) return;
    try {
        el.style.opacity = '0.5';
        const url = await getFileUrl(fileId, data);
        const a = document.createElement('a');
        a.href = url;
        a.download = data.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
    } catch (error) {
        alert("Download failed: " + error.message);
    } finally {
        el.style.opacity = '';
    }
};

function resetUploadUI() {
    uploadBtn.disabled = false;
    uploadProgress.classList.add('hidden');
    progressBar.style.width = '0%';
}

function finishUpload(message) {
    progressBar.style.width = '100%';
    setTimeout(() => {
        resetUploadUI();

        // Clear inputs
        fileInput.value = '';
        textInput.value = '';

        if (currentTab === 'file') {
            dropLabel.innerHTML = defaultDropLabel;
        }
    }, 500);
}

// Real-time Feed
const shareMeta = new Map(); // fileId -> metadata of Firestore-stored files
const q = query(sharesCollection, orderBy("timestamp", "desc"));
const unsubscribe = onSnapshot(q, (snapshot) => {
    feedContainer.innerHTML = ''; // Clear current feed

    if (snapshot.empty) {
        feedContainer.innerHTML = '<div class="glass-panel" style="padding: 2rem; text-align: center; color: var(--text-muted);">No files shared yet.</div>';
        return;
    }

    snapshot.forEach((doc) => {
        const data = doc.data();
        const card = document.createElement('div');
        card.className = 'feed-item glass-panel';

        // Date formatting
        let dateDisplay = 'Just now';
        if (data.timestamp) {
            // Check if it's a Firestore Timestamp (has toDate) or a Date object
            const dateObj = data.timestamp.toDate ? data.timestamp.toDate() : new Date(data.timestamp);
            dateDisplay = dateObj.toLocaleString('th-TH', {
                day: '2-digit', month: '2-digit', year: '2-digit',
                hour: '2-digit', minute: '2-digit', second: '2-digit'
            });
        }

        let contentHtml = '';
        const inFirestore = data.storage === 'firestore';
        if (inFirestore) shareMeta.set(doc.id, data);

        if (data.type === 'image' && inFirestore) {
            contentHtml = `<img class="feed-image" data-file-id="${doc.id}" alt="${escapeHtml(data.name)}" onclick="downloadShare('${doc.id}', this)">`;
        } else if (data.type === 'image') {
            contentHtml = `<img src="${escapeHtml(data.content)}" class="feed-image" onclick="window.open(this.src, '_blank')">`;
        } else if (data.type === 'file') {
            const href = inFirestore ? '#' : escapeHtml(data.content);
            const click = inFirestore ? `onclick="event.preventDefault(); downloadShare('${doc.id}', this)"` : 'target="_blank"';
            const sizeText = data.size ? ` (${(data.size / 1048576).toFixed(2)} MB)` : '';
            contentHtml = `
                <a href="${href}" ${click} class="feed-file">
                    <i class="fa-solid fa-file-pdf fa-2x"></i>
                    <div>
                        <p>${escapeHtml(data.name)}</p>
                        <small>Click to Download${sizeText}</small>
                    </div>
                </a>`;
        } else {
            contentHtml = `<p class="feed-text">${escapeHtml(data.content)}</p>`;
        }

        card.innerHTML = `
            <div class="feed-header-item">
                <span style="font-size: 0.8rem; opacity: 0.8;"><i class="fa-regular fa-clock"></i> ${dateDisplay}</span>
                <button class="delete-btn" onclick="requestDelete('${doc.id}', '${data.storagePath || ''}')">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
            <div class="feed-content">
                ${contentHtml}
            </div>
        `;
        feedContainer.appendChild(card);

        // Load Firestore-stored images (cached, so re-renders don't refetch)
        const img = card.querySelector('img[data-file-id]');
        if (img) {
            getFileUrl(doc.id, data)
                .then(url => { img.src = url; })
                .catch(err => console.error("Image load failed:", err));
        }
    });
}, (error) => {
    console.error("Error fetching data:", error);
    feedContainer.innerHTML = `<div class="glass-panel" style="padding: 1rem; color: #ef4444;">Error loading feed: ${error.message}<br><small>Check Firebase Console > Firestore Database > Rules</small></div>`;
});

// Security / XSS Prevention
function escapeHtml(text) {
    const div = document.createElement('div');
    div.innerText = text;
    return div.innerHTML;
}

// Deletion Logic
let itemToDelete = null;
let storagePathToDelete = null;
const modal = document.getElementById('loginModal');

window.requestDelete = (id, storagePath) => {
    // Check if already logged in (optional optimization)
    if (auth.currentUser) {
        if (confirm("Are you sure you want to delete this item?")) {
            performDelete(id, storagePath);
        }
    } else {
        itemToDelete = id;
        storagePathToDelete = storagePath;
        modal.classList.remove('hidden');
        document.getElementById('loginEmail').value = '';
        document.getElementById('loginPassword').value = '';
        document.getElementById('loginEmail').focus();
    }
};

window.closeModal = () => {
    modal.classList.add('hidden');
    itemToDelete = null;
    storagePathToDelete = null;
};

// Helper to perform delete
async function performDelete(id, storagePath) {
    try {
        const meta = shareMeta.get(id);
        if (meta && meta.chunkCount) {
            for (let i = 0; i < meta.chunkCount; i++) {
                await deleteDoc(doc(db, "shares", chunkId(id, i)));
            }
        }
        await deleteDoc(doc(db, "shares", id));
        if (storagePath) {
            const fileRef = ref(storage, storagePath);
            await deleteObject(fileRef);
        }
    } catch (error) {
        alert("Error deleting: " + error.message);
    }
}

document.getElementById('loginDeleteBtn').addEventListener('click', async () => {
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;

    try {
        // Log in
        await signInWithEmailAndPassword(auth, email, password);

        // If login success, delete item
        await performDelete(itemToDelete, storagePathToDelete);

        closeModal();
    } catch (error) {
        console.error(error);
        alert("Login Failed: " + error.message);
    }
});
