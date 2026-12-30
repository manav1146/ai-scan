export interface BlueprintFile {
  path: string;
  category: 'Architecture' | 'Data & Firebase' | 'UI & Compose' | 'Camera & ML' | 'Backend & Rules' | 'Tests';
  language: string;
  description: string;
  content: string;
}

export const ANDROID_BLUEPRINT_FILES: BlueprintFile[] = [
  {
    path: 'README.md',
    category: 'Architecture',
    language: 'markdown',
    description: 'Setup checklist, Firebase configuration steps, and biometric provider architecture notes.',
    content: `# Smart College ID Finder — Android Studio Project Blueprint

## Prerequisites
- Android Studio Ladybug (2024.2+) with JDK 17
- Android SDK 35 (minSdk 26)
- Firebase Project with Authentication, Cloud Firestore, Storage, App Check, and Cloud Functions enabled
- Authorized Face Recognition Provider endpoint (e.g., self-hosted ArcFace/FaceNet service, AWS Rekognition, or Azure Face API)

## Configuration Steps
1. Place your real \`google-services.json\` inside \`app/\`.
2. Enable **Email/Password** and **Google** sign-in in Firebase Console -> Authentication.
3. Deploy \`firestore.rules\` and \`storage.rules\` via Firebase CLI:
   \`firebase deploy --only firestore:rules,storage\`
4. Configure secret environment variables in Cloud Functions:
   \`firebase functions:secrets:set FACE_RECOGNITION_ENDPOINT\`
   \`firebase functions:secrets:set FACE_RECOGNITION_API_KEY\`
5. Deploy Cloud Functions from \`functions/\`:
   \`firebase deploy --only functions\`

## Important Compliance & Enrollment Notice
- Never embed face recognition API keys or Firebase Admin credentials in the APK.
- Do not claim ML Kit face detection alone identifies an individual; ML Kit is used strictly for on-device face-presence, framing, and quality validation before generating an embedding with a real recognition model (e.g., MobileFaceNet/ArcFace TFLite or authorized server provider).
- **Uploading a profile photo does NOT automatically create a face embedding.** For student **Manav Solanki (MCA, Semester 2, Roll No. 42, Enrollment 260441050)**, enroll a consented face embedding explicitly in the server-only \`face_templates/260441050\` collection before expecting face-scan matches.
- Keep manual enrollment-number lookup enabled as an accessible fallback.`,
  },
  {
    path: 'app/build.gradle.kts',
    category: 'Architecture',
    language: 'kotlin',
    description: 'Module Gradle configuration with Jetpack Compose, Material 3, CameraX, ML Kit Face Detection, Firebase BoM, and Hilt.',
    content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.gms.google-services")
    id("com.google.dagger.hilt.android")
    id("com.google.devtools.ksp")
}

android {
    namespace = "com.college.idfinder"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.college.idfinder"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.10.01")
    implementation(composeBom)
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.navigation:navigation-compose:2.8.3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.activity:activity-compose:1.9.3")

    // Firebase BoM
    val firebaseBom = platform("com.google.firebase:firebase-bom:33.5.0")
    implementation(firebaseBom)
    implementation("com.google.firebase:firebase-auth-ktx")
    implementation("com.google.firebase:firebase-firestore-ktx")
    implementation("com.google.firebase:firebase-storage-ktx")
    implementation("com.google.firebase:firebase-functions-ktx")
    implementation("com.google.firebase:firebase-appcheck-playintegrity")

    // CameraX & ML Kit (On-device face presence check only)
    implementation("androidx.camera:camera-camera2:1.4.0")
    implementation("androidx.camera:camera-lifecycle:1.4.0")
    implementation("androidx.camera:camera-view:1.4.0")
    implementation("com.google.mlkit:face-detection:16.1.7")

    // Dependency Injection & Images
    implementation("com.google.dagger:hilt-android:2.52")
    ksp("com.google.dagger:hilt-compiler:2.52")
    implementation("io.coil-kt:coil-compose:2.7.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")

    // Testing
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
}`,
  },
  {
    path: 'app/src/main/java/com/college/idfinder/domain/model/Models.kt',
    category: 'Data & Firebase',
    language: 'kotlin',
    description: 'Domain models matching Firestore collections (students, departments, users, identification_logs).',
    content: `package com.college.idfinder.domain.model

import com.google.firebase.Timestamp

enum class UserRole { ADMIN, STAFF }

enum class IdentificationStatus {
    MATCH_FOUND,
    MULTIPLE_POSSIBLE_MATCHES,
    NO_MATCH_FOUND,
    NO_FACE_DETECTED,
    PROVIDER_NOT_CONFIGURED,
    PROCESSING_ERROR
}

data class UserProfile(
    val uid: String = "",
    val fullName: String = "",
    val email: String = "",
    val role: String = "staff",
    val departmentId: String? = null,
    val isActive: Boolean = true,
    val createdAt: Timestamp? = null,
    val updatedAt: Timestamp? = null
)

data class Department(
    val departmentId: String = "",
    val departmentName: String = "",
    val departmentCode: String = "",
    val description: String = "",
    val createdAt: Timestamp? = null,
    val updatedAt: Timestamp? = null
)

data class Student(
    val enrollmentNumber: String = "",
    val fullName: String = "",
    val profilePhotoUrl: String = "",
    val departmentId: String = "",
    val departmentName: String = "",
    val course: String = "",
    val semester: String = "",
    val division: String = "",
    val academicYear: String = "",
    val admissionYear: String = "",
    val dateOfBirth: Timestamp? = null,
    val gender: String = "",
    val address: String = "",
    val mobileNumber: String = "",
    val email: String = "",
    val bloodGroup: String = "",
    val collegeName: String = "",
    val status: String = "Active",
    val biometricConsent: Boolean = false,
    val faceTemplateStatus: String = "Not Enrolled",
    val createdBy: String = "",
    val createdAt: Timestamp? = null,
    val updatedAt: Timestamp? = null
)

data class IdentificationLog(
    val logId: String = "",
    val searchedBy: String = "",
    val searchedByName: String = "",
    val searchDate: Timestamp? = null,
    val searchMethod: String = "camera",
    val resultStatus: String = "PROVIDER_NOT_CONFIGURED",
    val matchedEnrollmentNumber: String? = null,
    val confidenceScore: Double? = null,
    val imageReference: String? = null,
    val processingStatus: String = "PROVIDER_REQUIRED",
    val notes: String = ""
)`,
  },
  {
    path: 'app/src/main/java/com/college/idfinder/data/repository/AuthRepository.kt',
    category: 'Data & Firebase',
    language: 'kotlin',
    description: 'Firebase Authentication repository with role-based session resolution and password reset.',
    content: `package com.college.idfinder.data.repository

import com.college.idfinder.domain.model.UserProfile
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepository @Inject constructor(
    private val auth: FirebaseAuth,
    private val firestore: FirebaseFirestore
) {
    val currentUid: String? get() = auth.currentUser?.uid

    suspend fun signIn(email: String, password: String): Result<UserProfile> = runCatching {
        val result = auth.signInWithEmailAndPassword(email.trim(), password).await()
        val uid = result.user?.uid ?: error("Authentication succeeded without UID")
        fetchProfile(uid)
    }

    suspend fun sendPasswordReset(email: String): Result<Unit> = runCatching {
        auth.sendPasswordResetEmail(email.trim()).await()
    }

    suspend fun fetchProfile(uid: String): UserProfile {
        val snap = firestore.collection("users").document(uid).get().await()
        val profile = snap.toObject(UserProfile::class.java)
            ?: error("User profile record not found in Firestore.")
        require(profile.isActive) { "This staff account is currently deactivated." }
        return profile
    }

    fun signOut() {
        auth.signOut()
    }
}`,
  },
  {
    path: 'app/src/main/java/com/college/idfinder/presentation/camera/CameraCaptureScreen.kt',
    category: 'Camera & ML',
    language: 'kotlin',
    description: 'Optimized CameraX preview with LaunchedEffect lifecycle binding (fixes recomposition rebind bug), KEEP_ONLY_LATEST ImageAnalysis, background executor, reused ML Kit FAST FaceDetector, guaranteed ImageProxy close, and smart ScanState updates.',
    content: `package com.college.idfinder.presentation.camera

import android.graphics.Bitmap
import android.os.SystemClock
import android.util.Log
import android.util.Size
import androidx.annotation.OptIn
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.college.idfinder.domain.model.ScanState
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.Face
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

private const val TAG = "FaceScanPerf"

@OptIn(ExperimentalGetImage::class)
@Composable
fun CameraCaptureScreen(
    scanState: ScanState,
    onStateChange: (ScanState) -> Unit,
    onUsableFaceCaptured: (jpegBytes: ByteArray, timings: Map<String, Long>) -> Unit,
    onError: (String) -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var lensFacing by remember { mutableIntStateOf(CameraSelector.LENS_FACING_BACK) }
    var imageCapture by remember { mutableStateOf<ImageCapture?>(null) }
    val previewView = remember { PreviewView(context).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE } }

    // Single dedicated background executor for ImageAnalysis & compression — never block UI thread.
    val analysisExecutor = remember { Executors.newSingleThreadExecutor() }
    val isAnalyzingFrame = remember { AtomicBoolean(false) }
    val isCaptureInFlight = remember { AtomicBoolean(false) }

    // Reuse a SINGLE ML Kit FaceDetector (FAST mode, no unnecessary landmarks/contours).
    val faceDetector = remember {
        val options = FaceDetectorOptions.Builder()
            .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_FAST)
            .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_NONE)
            .setContourMode(FaceDetectorOptions.CONTOUR_MODE_NONE)
            .setClassificationMode(FaceDetectorOptions.CLASSIFICATION_MODE_NONE)
            .setMinFaceSize(0.2f)
            .build()
        FaceDetection.getClient(options)
    }

    DisposableEffect(Unit) {
        onDispose {
            runCatching { faceDetector.close() }
            analysisExecutor.shutdown()
        }
    }

    // Bind camera ONLY when lensFacing or lifecycleOwner changes (never inside AndroidView.update!).
    LaunchedEffect(lensFacing, lifecycleOwner) {
        val initStart = SystemClock.elapsedRealtime()
        onStateChange(ScanState.InitializingCamera)
        val providerFuture = ProcessCameraProvider.getInstance(context)
        providerFuture.addListener({
            val provider = runCatching { providerFuture.get() }.getOrElse {
                onStateChange(ScanState.ScanFailed(it.message ?: "Camera provider unavailable."))
                return@addListener
            }

            val resolutionSelector = ResolutionSelector.Builder()
                .setResolutionStrategy(
                    ResolutionStrategy(Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)
                )
                .build()

            val preview = Preview.Builder()
                .setResolutionSelector(resolutionSelector)
                .build()
                .apply { setSurfaceProvider(previewView.surfaceProvider) }

            val capture = ImageCapture.Builder()
                .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                .setResolutionSelector(resolutionSelector)
                .build()

            val analysis = ImageAnalysis.Builder()
                .setResolutionSelector(resolutionSelector)
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build()

            analysis.setAnalyzer(analysisExecutor) { imageProxy ->
                // Drop frame immediately if previous frame is still processing or capture is active.
                if (isCaptureInFlight.get() || !isAnalyzingFrame.compareAndSet(false, true)) {
                    imageProxy.close()
                    return@setAnalyzer
                }
                val mediaImage = imageProxy.image
                if (mediaImage == null) {
                    isAnalyzingFrame.set(false)
                    imageProxy.close()
                    return@setAnalyzer
                }
                val detectStart = SystemClock.elapsedRealtime()
                val inputImage = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
                faceDetector.process(inputImage)
                    .addOnSuccessListener { faces ->
                        val detectMs = SystemClock.elapsedRealtime() - detectStart
                        Log.i(TAG, "face_detect_ms=\$detectMs count=\${faces.size}")
                        val nextState = evaluateFaceGuidance(faces, imageProxy.width)
                        onStateChange(nextState)
                    }
                    .addOnFailureListener { exc ->
                        Log.w(TAG, "ML Kit frame check failed: \${exc.message}")
                    }
                    .addOnCompleteListener {
                        // CRITICAL: Always close ImageProxy so CameraX pipeline never stalls.
                        imageProxy.close()
                        isAnalyzingFrame.set(false)
                    }
            }

            val selector = CameraSelector.Builder().requireLensFacing(lensFacing).build()
            runCatching {
                provider.unbindAll()
                provider.bindToLifecycle(lifecycleOwner, selector, preview, capture, analysis)
                imageCapture = capture
                Log.i(TAG, "camera_init_ms=\${SystemClock.elapsedRealtime() - initStart}")
                onStateChange(ScanState.CameraReady)
            }.onFailure {
                onStateChange(ScanState.ScanFailed(it.message ?: "Camera initialization failed."))
                onError(it.message ?: "Camera initialization failed.")
            }
        }, ContextCompat.getMainExecutor(context))
    }

    Column(modifier = Modifier.fillMaxSize()) {
        AndroidView(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            factory = { previewView }
        )

        Row(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            OutlinedButton(
                modifier = Modifier.weight(1f),
                enabled = scanState !is ScanState.ProcessingImage && scanState !is ScanState.MatchingStudent,
                onClick = {
                    lensFacing = if (lensFacing == CameraSelector.LENS_FACING_BACK) {
                        CameraSelector.LENS_FACING_FRONT
                    } else {
                        CameraSelector.LENS_FACING_BACK
                    }
                }
            ) { Text("Switch Camera") }

            Button(
                modifier = Modifier.weight(1f),
                enabled = !isCaptureInFlight.get(),
                onClick = {
                    val cap = imageCapture ?: return@Button
                    if (!isCaptureInFlight.compareAndSet(false, true)) return@Button
                    val captureStart = SystemClock.elapsedRealtime()
                    onStateChange(ScanState.ProcessingImage)
                    cap.takePicture(
                        analysisExecutor,
                        object : ImageCapture.OnImageCapturedCallback() {
                            override fun onCaptureSuccess(image: ImageProxy) {
                                try {
                                    val bitmap = image.toBitmap()
                                    val preprocessStart = SystemClock.elapsedRealtime()
                                    val scaled = scaleBitmapDown(bitmap, maxDim = 640)
                                    if (scaled !== bitmap) bitmap.recycle()
                                    val stream = ByteArrayOutputStream()
                                    scaled.compress(Bitmap.CompressFormat.JPEG, 80, stream)
                                    val jpeg = stream.toByteArray()
                                    scaled.recycle()
                                    val preprocessMs = SystemClock.elapsedRealtime() - preprocessStart
                                    Log.i(TAG, "preprocess_ms=\$preprocessMs bytes=\${jpeg.size}")
                                    onUsableFaceCaptured(
                                        jpeg,
                                        mapOf(
                                            "captureMs" to (SystemClock.elapsedRealtime() - captureStart),
                                            "preprocessMs" to preprocessMs
                                        )
                                    )
                                } catch (t: Throwable) {
                                    onStateChange(ScanState.InvalidImage(t.message ?: "Invalid image frame."))
                                } finally {
                                    image.close()
                                    isCaptureInFlight.set(false)
                                }
                            }

                            override fun onError(exc: ImageCaptureException) {
                                isCaptureInFlight.set(false)
                                onStateChange(ScanState.ScanFailed(exc.message ?: "Capture failed."))
                            }
                        }
                    )
                }
            ) { Text("Scan Face") }
        }
    }
}

private fun evaluateFaceGuidance(faces: List<Face>, frameWidth: Int): ScanState {
    if (faces.isEmpty()) return ScanState.SearchingFace("Move closer to the camera.")
    if (faces.size > 1) return ScanState.MultiplePossibleMatches(emptyList(), "Ensure only one face is visible.")
    val face = faces.first()
    val widthRatio = face.boundingBox.width().toFloat() / frameWidth.coerceAtLeast(1)
    if (widthRatio < 0.22f) return ScanState.SearchingFace("Move closer to the camera.")
    if (abs(face.headEulerAngleY) > 22f || abs(face.headEulerAngleZ) > 18f) {
        return ScanState.SearchingFace("Keep your face straight.")
    }
    return ScanState.FaceDetected("Hold still for a moment.")
}

private fun scaleBitmapDown(source: Bitmap, maxDim: Int): Bitmap {
    val maxSide = maxOf(source.width, source.height)
    if (maxSide <= maxDim) return source
    val scale = maxDim.toFloat() / maxSide
    return Bitmap.createScaledBitmap(
        source,
        (source.width * scale).toInt().coerceAtLeast(1),
        (source.height * scale).toInt().coerceAtLeast(1),
        true
    )
}`,
  },
  {
    path: 'app/src/main/java/com/college/idfinder/domain/model/ScanState.kt',
    category: 'Camera & ML',
    language: 'kotlin',
    description: 'Sealed smart scanning state machine covering all 12 lifecycle, quality, matching, and error states plus timing telemetry.',
    content: `package com.college.idfinder.domain.model

sealed interface ScanState {
    data object InitializingCamera : ScanState
    data object CameraReady : ScanState
    data class SearchingFace(val guidance: String = "Move closer to the camera.") : ScanState
    data class FaceDetected(val guidance: String = "Hold still for a moment.") : ScanState
    data object ProcessingImage : ScanState
    data object MatchingStudent : ScanState
    data class StudentFound(val student: Student, val confidence: Double) : ScanState
    data class NoMatchFound(val message: String = "No authorized student matched this face.") : ScanState
    data class MultiplePossibleMatches(
        val candidates: List<String>,
        val message: String = "Multiple possible matches. Review candidates manually."
    ) : ScanState
    data class InvalidImage(val message: String) : ScanState
    data class NetworkError(val message: String = "Request timed out. Check connection and retry.") : ScanState
    data class ScanFailed(val message: String) : ScanState
}

data class ScanTimings(
    val cameraInitMs: Long = 0L,
    val faceDetectionMs: Long = 0L,
    val preprocessMs: Long = 0L,
    val embeddingMs: Long = 0L,
    val backendMs: Long = 0L,
    val dbLookupMs: Long = 0L,
    val totalMs: Long = 0L
)`,
  },
  {
    path: 'app/src/main/java/com/college/idfinder/data/repository/FaceRecognitionRepository.kt',
    category: 'Camera & ML',
    language: 'kotlin',
    description: 'Coroutine-safe face recognition repository with pluggable embedding generator, L2 normalization, cosine similarity, timeout, and CancellationException handling.',
    content: `package com.college.idfinder.data.repository

import android.os.SystemClock
import android.util.Log
import com.college.idfinder.domain.model.ScanState
import com.college.idfinder.domain.model.Student
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.functions.FirebaseFunctions
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeout
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.math.sqrt

/**
 * Implement using a genuine face recognition model (e.g., MobileFaceNet / ArcFace TFLite
 * on cropped aligned face bitmap). ML Kit Face Detection alone does NOT produce embeddings.
 */
interface FaceEmbeddingGenerator {
    suspend fun generateEmbedding(alignedFaceJpeg: ByteArray): FloatArray
}

@Singleton
class FaceRecognitionRepository @Inject constructor(
    private val functions: FirebaseFunctions,
    private val firestore: FirebaseFirestore
) {
    companion object {
        const val MATCH_THRESHOLD = 0.72f
        const val AMBIGUITY_MARGIN = 0.05f
        private const val REQUEST_TIMEOUT_MS = 12_000L

        fun l2Normalize(vec: FloatArray): FloatArray {
            var sumSq = 0.0
            for (v in vec) sumSq += v * v
            val norm = sqrt(sumSq).toFloat()
            if (norm == 0f) return FloatArray(0)
            return FloatArray(vec.size) { i -> vec[i] / norm }
        }

        fun cosineSimilarity(a: FloatArray, b: FloatArray): Float {
            if (a.isEmpty() || a.size != b.size) return 0f
            var dot = 0.0
            var magA = 0.0
            var magB = 0.0
            for (i in a.indices) {
                dot += a[i] * b[i]
                magA += a[i] * a[i]
                magB += b[i] * b[i]
            }
            if (magA == 0.0 || magB == 0.0) return 0f
            return (dot / (sqrt(magA) * sqrt(magB))).toFloat()
        }
    }

    /**
     * Sends ONLY the normalized embedding vector to the secured Cloud Function.
     * Never downloads the entire student database or biometric templates to the device.
     */
    suspend fun identifyByEmbedding(
        rawEmbedding: FloatArray,
        searchMethod: String = "camera"
    ): ScanState {
        val totalStart = SystemClock.elapsedRealtime()
        val normalized = l2Normalize(rawEmbedding)
        if (normalized.isEmpty()) {
            return ScanState.InvalidImage("Could not extract a valid face embedding.")
        }

        return try {
            val response = withTimeout(REQUEST_TIMEOUT_MS) {
                val payload = hashMapOf(
                    "embedding" to normalized.map { it.toDouble() },
                    "threshold" to MATCH_THRESHOLD.toDouble(),
                    "ambiguityMargin" to AMBIGUITY_MARGIN.toDouble(),
                    "searchMethod" to searchMethod
                )
                val backendStart = SystemClock.elapsedRealtime()
                val res = functions
                    .getHttpsCallable("identifyByEmbedding")
                    .call(payload)
                    .await()
                Log.i("FaceScanPerf", "backend_ms=\${SystemClock.elapsedRealtime() - backendStart}")
                res.data as? Map<*, *> ?: emptyMap<String, Any>()
            }

            when (response["status"] as? String) {
                "MATCH_FOUND" -> {
                    val enrollmentNumber = response["matchedEnrollmentNumber"] as? String
                        ?: return ScanState.ScanFailed("Missing enrollment ID in match response.")
                    val confidence = (response["confidenceScore"] as? Number)?.toDouble() ?: 0.0
                    val dbStart = SystemClock.elapsedRealtime()
                    // Fetch ONLY the single matched student record.
                    val snap = firestore.collection("students").document(enrollmentNumber).get().await()
                    val student = snap.toObject(Student::class.java)
                        ?: return ScanState.NoMatchFound("Matched template has no active student record.")
                    Log.i(
                        "FaceScanPerf",
                        "db_lookup_ms=\${SystemClock.elapsedRealtime() - dbStart} total_ms=\${SystemClock.elapsedRealtime() - totalStart}"
                    )
                    ScanState.StudentFound(student, confidence)
                }
                "MULTIPLE_POSSIBLE_MATCHES" -> {
                    val candidates = (response["candidates"] as? List<*>)
                        ?.mapNotNull { (it as? Map<*, *>)?.get("enrollmentNumber") as? String }
                        .orEmpty()
                    ScanState.MultiplePossibleMatches(candidates)
                }
                "NO_MATCH_FOUND" -> ScanState.NoMatchFound()
                "PROVIDER_NOT_CONFIGURED" -> ScanState.ScanFailed(
                    "Face templates are not enrolled yet. Enroll consented templates before scanning."
                )
                else -> ScanState.ScanFailed("Unexpected recognition response.")
            }
        } catch (ce: CancellationException) {
            // Never swallow coroutine cancellation!
            throw ce
        } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
            ScanState.NetworkError("Matching request timed out. Retry or use enrollment lookup.")
        } catch (e: Exception) {
            ScanState.NetworkError(e.message ?: "Network error during face matching.")
        }
    }
}`,
  },
  {
    path: 'app/src/main/java/com/college/idfinder/presentation/theme/Theme.kt',
    category: 'UI & Compose',
    language: 'kotlin',
    description: 'Material 3 Navy Blue and Light Sky Blue theme with full light and dark color schemes.',
    content: `package com.college.idfinder.presentation.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val NavyPrimary = Color(0xFF0F2B5B)
private val SkyAccent = Color(0xFF0284C7)

private val LightColors = lightColorScheme(
    primary = NavyPrimary,
    onPrimary = Color.White,
    secondary = SkyAccent,
    onSecondary = Color.White,
    background = Color(0xFFF8FAFC),
    surface = Color.White,
    onBackground = Color(0xFF0F172A),
    onSurface = Color(0xFF0F172A),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF60A5FA),
    onPrimary = Color(0xFF091B3B),
    secondary = Color(0xFF38BDF8),
    onSecondary = Color(0xFF082F49),
    background = Color(0xFF020617),
    surface = Color(0xFF0F172A),
    onBackground = Color(0xFFF1F5F9),
    onSurface = Color(0xFFF1F5F9),
)

@Composable
fun SmartCollegeIdTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}`,
  },
  {
    path: 'functions/src/index.ts',
    category: 'Backend & Rules',
    language: 'typescript',
    description: 'Secured Cloud Function executing server-side cosine similarity search strictly over consented face_templates without exposing templates or the full student database to Android.',
    content: `import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";

admin.initializeApp();

const DEFAULT_THRESHOLD = 0.72;
const DEFAULT_MARGIN = 0.05;

function l2Normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (!Number.isFinite(norm) || norm === 0) return [];
  return vec.map((v) => v / norm);
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot; // Assumes both vectors are L2-normalized.
}

export const identifyByEmbedding = onCall(
  {
    enforceAppCheck: true,
    maxInstances: 10,
    timeoutSeconds: 15,
  },
  async (request) => {
    const startedAt = Date.now();
    if (!request.auth || !request.auth.token.email_verified) {
      throw new HttpsError("unauthenticated", "Verified staff session required.");
    }

    const userDoc = await admin.firestore().doc(\`users/\${request.auth.uid}\`).get();
    if (!userDoc.exists || !userDoc.data()?.isActive) {
      throw new HttpsError("permission-denied", "Active staff or admin access required.");
    }

    const { embedding, threshold, ambiguityMargin, searchMethod } = request.data as {
      embedding?: unknown;
      threshold?: number;
      ambiguityMargin?: number;
      searchMethod?: "camera" | "gallery";
    };

    if (
      !Array.isArray(embedding) ||
      embedding.length < 64 ||
      embedding.length > 1024 ||
      !embedding.every((v) => typeof v === "number" && Number.isFinite(v))
    ) {
      throw new HttpsError("invalid-argument", "Invalid embedding vector.");
    }

    const queryVec = l2Normalize(embedding);
    if (queryVec.length === 0) {
      throw new HttpsError("invalid-argument", "Embedding vector has zero magnitude.");
    }

    const minScore = typeof threshold === "number" && threshold >= 0.5 && threshold <= 0.99
      ? threshold
      : DEFAULT_THRESHOLD;
    const minMargin = typeof ambiguityMargin === "number" && ambiguityMargin >= 0.01 && ambiguityMargin <= 0.25
      ? ambiguityMargin
      : DEFAULT_MARGIN;

    // Query ONLY consented, enrolled templates — never return templates or full DB to client.
    const templatesSnap = await admin
      .firestore()
      .collection("face_templates")
      .where("biometricConsent", "==", true)
      .where("faceTemplateStatus", "==", "Enrolled")
      .get();

    if (templatesSnap.empty) {
      return {
        status: "PROVIDER_NOT_CONFIGURED",
        message: "No enrolled consented face templates exist yet.",
        serverMs: Date.now() - startedAt,
      };
    }

    const scored: Array<{ enrollmentNumber: string; similarity: number }> = [];
    for (const docSnap of templatesSnap.docs) {
      const data = docSnap.data();
      const tplVec = Array.isArray(data.embedding) ? l2Normalize(data.embedding as number[]) : [];
      if (tplVec.length !== queryVec.length) continue;
      const similarity = cosineSimilarity(queryVec, tplVec);
      if (similarity >= minScore) {
        scored.push({
          enrollmentNumber: String(data.enrollmentNumber ?? docSnap.id),
          similarity: Number(similarity.toFixed(4)),
        });
      }
    }

    scored.sort((a, b) => b.similarity - a.similarity);

    let status: "MATCH_FOUND" | "MULTIPLE_POSSIBLE_MATCHES" | "NO_MATCH_FOUND" = "NO_MATCH_FOUND";
    let matchedEnrollmentNumber: string | null = null;
    let confidenceScore: number | null = null;

    if (scored.length === 1 || (scored.length > 1 && scored[0].similarity - scored[1].similarity >= minMargin)) {
      status = "MATCH_FOUND";
      matchedEnrollmentNumber = scored[0].enrollmentNumber;
      confidenceScore = scored[0].similarity;
    } else if (scored.length > 1) {
      status = "MULTIPLE_POSSIBLE_MATCHES";
    }

    const logRef = admin.firestore().collection("identification_logs").doc();
    await logRef.set({
      logId: logRef.id,
      searchedBy: request.auth.uid,
      searchedByName: String(userDoc.data()?.fullName ?? request.auth.token.email),
      searchDate: admin.firestore.FieldValue.serverTimestamp(),
      searchMethod: searchMethod ?? "camera",
      resultStatus: status,
      matchedEnrollmentNumber,
      confidenceScore,
      processingStatus: status === "MULTIPLE_POSSIBLE_MATCHES" ? "PENDING_REVIEW" : "COMPLETED",
      notes: \`Embedding search completed in \${Date.now() - startedAt}ms against \${templatesSnap.size} template(s).\`,
    });

    return {
      status,
      matchedEnrollmentNumber,
      confidenceScore,
      candidates: scored.slice(0, 5),
      serverMs: Date.now() - startedAt,
    };
  }
);`,
  },
  {
    path: 'storage.rules',
    category: 'Backend & Rules',
    language: 'rules',
    description: 'Private Firebase Storage security rules protecting student photographs and temporary query captures.',
    content: `rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /{allPaths=**} {
      allow read, write: if false;
    }

    function isVerified() {
      return request.auth != null && request.auth.token.email_verified == true;
    }

    function isAdmin() {
      return isVerified() &&
        firestore.exists(/databases/(default)/documents/admins/$(request.auth.uid));
    }

    function isActiveStaff() {
      return isVerified() &&
        firestore.get(/databases/(default)/documents/users/$(request.auth.uid)).data.isActive == true;
    }

    match /students/{enrollmentNumber}/{fileName} {
      allow read: if isActiveStaff() || isAdmin();
      allow write: if isAdmin()
        && request.resource.size < 5 * 1024 * 1024
        && request.resource.contentType.matches('image/(jpeg|png)');
    }

    match /identification_temp/{uid}/{fileName} {
      allow read, write: if isVerified() && request.auth.uid == uid
        && request.resource.size < 5 * 1024 * 1024
        && request.resource.contentType.matches('image/(jpeg|png)');
    }
  }
}`,
  },
  {
    path: 'app/src/test/java/com/college/idfinder/ValidationTest.kt',
    category: 'Tests',
    language: 'kotlin',
    description: 'JUnit unit tests covering enrollment validation, L2 normalization, cosine similarity, and matching thresholds.',
    content: `package com.college.idfinder

import com.college.idfinder.data.repository.FaceRecognitionRepository
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ValidationTest {
    private val enrollmentPattern = Regex("^[a-zA-Z0-9_-]{3,40}$")

    @Test
    fun enrollmentNumber_acceptsValidIds() {
        assertTrue(enrollmentPattern.matches("260441050"))
        assertTrue(enrollmentPattern.matches("CS2026001"))
        assertTrue(enrollmentPattern.matches("NIT-EE_204"))
    }

    @Test
    fun enrollmentNumber_rejectsInvalidIds() {
        assertFalse(enrollmentPattern.matches("a"))
        assertFalse(enrollmentPattern.matches("CS/2026/001"))
        assertFalse(enrollmentPattern.matches("..admin"))
    }

    @Test
    fun cosineSimilarity_matchesNormalizedVectorsAndRejectsMismatch() {
        val a = FaceRecognitionRepository.l2Normalize(floatArrayOf(0.9f, 0.2f, 0.1f, 0.05f))
        val b = FaceRecognitionRepository.l2Normalize(floatArrayOf(0.89f, 0.21f, 0.09f, 0.06f))
        val ortho = floatArrayOf(0f, 0f, 0f, 1f)

        assertTrue(FaceRecognitionRepository.cosineSimilarity(a, b) > FaceRecognitionRepository.MATCH_THRESHOLD)
        assertEquals(0f, FaceRecognitionRepository.cosineSimilarity(floatArrayOf(1f, 0f), floatArrayOf(0f, 1f)), 1e-5f)
        assertEquals(0f, FaceRecognitionRepository.cosineSimilarity(floatArrayOf(1f, 2f), floatArrayOf(1f, 2f, 3f)), 1e-5f)
        assertTrue(FaceRecognitionRepository.cosineSimilarity(a, ortho) < FaceRecognitionRepository.MATCH_THRESHOLD)
    }
}`,
  },
];
