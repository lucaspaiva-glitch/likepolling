package com.likepolling.pocketbot.mobile

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class KeyArgs {
    lateinit var id: String
    var key: List<Int>? = null
}

@InvokeArg
class BrainArgs {
    lateinit var directory: String
}

@InvokeArg
class ApkArgs {
    lateinit var url: String
}

@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")])
class PocketBotPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun requestMicrophone(invoke: Invoke) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            microphonePermissionResult(invoke)
        } else {
            requestPermissionForAlias("microphone", invoke, "microphonePermissionResult")
        }
    }

    @PermissionCallback
    fun microphonePermissionResult(invoke: Invoke) {
        invoke.resolve(JSObject().put("granted", getPermissionState("microphone") == PermissionState.GRANTED))
    }

    private fun keyFile(id: String): AtomicFile {
        require(id.matches(Regex("[a-zA-Z0-9_-]{1,64}")))
        return AtomicFile(File(activity.noBackupFilesDir, "pocket-key-$id"))
    }

    @Synchronized
    private fun wrappingKey(create: Boolean): SecretKey {
        val alias = "pocket-bot-keys-v1"
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        check(create)
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build())
        }.generateKey()
    }

    @Command
    fun loadKey(invoke: Invoke) {
        try {
            val id = invoke.parseArgs(KeyArgs::class.java).id
            val file = keyFile(id)
            val sealed = try {
                file.readFully()
            } catch (e: java.io.FileNotFoundException) {
                if (file.baseFile.exists()) throw e
                invoke.resolve(JSObject())
                return
            }
            require(sealed.size == 12 + 32 + 16)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, wrappingKey(false), GCMParameterSpec(128, sealed.copyOfRange(0, 12)))
            cipher.updateAAD(id.toByteArray())
            val bytes = cipher.doFinal(sealed, 12, sealed.size - 12)
            try {
                invoke.resolve(JSObject().put("key", org.json.JSONArray(bytes.map { it.toInt() and 255 })))
            } finally {
                bytes.fill(0)
            }
        } catch (_: Exception) {
            invoke.reject("Android key storage is unavailable")
        }
    }

    @Command
    fun storeKey(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(KeyArgs::class.java)
            val file = keyFile(args.id)
            val values = requireNotNull(args.key)
            require(values.size == 32 && values.all { it in 0..255 })
            val bytes = ByteArray(32) { values[it].toByte() }
            try {
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.ENCRYPT_MODE, wrappingKey(true))
                require(cipher.iv.size == 12)
                cipher.updateAAD(args.id.toByteArray())
                val sealed = cipher.iv + cipher.doFinal(bytes)
                val out = file.startWrite()
                try {
                    out.write(sealed)
                    file.finishWrite(out)
                } catch (e: Exception) {
                    file.failWrite(out)
                    throw e
                }
            } finally {
                bytes.fill(0)
            }
            invoke.resolve(JSObject())
        } catch (_: Exception) {
            invoke.reject("Android key storage is unavailable")
        }
    }

    @Command
    fun installBrain(invoke: Invoke) {
        try {
            val version = activity.assets.open("pocket-bot/pocket-brain.sha256").bufferedReader().use { it.readText() }
            require(version.matches(Regex("[0-9a-f]{64}")))
            val directory = File(invoke.parseArgs(BrainArgs::class.java).directory)
            check(directory.isDirectory || directory.mkdirs())
            val brain = File(directory, "bundled-brain-$version.sqlite")
            if (!brain.isFile) {
                val atomic = AtomicFile(brain)
                val out = atomic.startWrite()
                try {
                    activity.assets.open("pocket-bot/pocket-brain.sqlite").use { it.copyTo(out) }
                    atomic.finishWrite(out)
                } catch (e: Exception) {
                    atomic.failWrite(out)
                    throw e
                }
            }
            check(brain.isFile)
            directory.listFiles { file -> file.name.matches(Regex("bundled-brain-[0-9a-f]{64}\\.sqlite")) }
                ?.filter { it != brain }?.forEach { it.delete() }
            invoke.resolve(JSObject().put("path", brain.absolutePath))
        } catch (_: Exception) {
            invoke.reject("Could not read the bundled Pocket Bot brain")
        }
    }

    @Command
    fun openApk(invoke: Invoke) {
        try {
            val url = Uri.parse(invoke.parseArgs(ApkArgs::class.java).url)
            require(url.scheme == "https" && url.host == "github.com")
            activity.startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
            invoke.resolve(JSObject())
        } catch (_: Exception) {
            invoke.reject("Could not open the APK download")
        }
    }
}
