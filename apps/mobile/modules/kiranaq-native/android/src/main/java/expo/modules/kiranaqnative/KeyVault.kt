package expo.modules.kiranaqnative

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.ProviderException
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec

/**
 * Signing keys in the Android Keystore. The private key is created inside it and cannot be read out, even by this app.
 * StrongBox, a separate security chip, is used where the phone has one, then the trusted environment, then software.
 */
internal class KeyVault(private val context: Context) {
  private val store = KeyStore.getInstance(PROVIDER).apply { load(null) }

  fun ensure(alias: String): Map<String, Any> {
    if (!store.containsAlias(alias)) create(alias)
    return describe(alias)
  }

  private fun create(alias: String) {
    val strongBox = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && context.packageManager.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)
    // Some phones cannot attest, and some report a StrongBox that then refuses. Each step asks for a little less.
    for ((box, attest) in listOf(true to true, true to false, false to true, false to false)) {
      if (box && !strongBox) continue
      try { generate(alias, box, attest); return } catch (e: StrongBoxUnavailableException) { continue } catch (e: ProviderException) { continue }
    }
    throw IllegalStateException("This phone could not create a signing key")
  }

  private fun generate(alias: String, strongBox: Boolean, attest: Boolean) {
    val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
      .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
      .setDigests(KeyProperties.DIGEST_SHA256)
    if (attest) spec.setAttestationChallenge(alias.toByteArray(Charsets.UTF_8))
    if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) spec.setIsStrongBoxBacked(true)
    KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, PROVIDER).apply { initialize(spec.build()) }.generateKeyPair()
  }

  private fun describe(alias: String): Map<String, Any> {
    val key = store.getKey(alias, null) as PrivateKey
    val chain = store.getCertificateChain(alias) ?: emptyArray()
    val info = KeyFactory.getInstance(key.algorithm, PROVIDER).getKeySpec(key, KeyInfo::class.java)
    val backing = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) when (info.securityLevel) {
      KeyProperties.SECURITY_LEVEL_STRONGBOX -> "strongbox"
      KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> "tee"
      else -> "software"
    } else {
      @Suppress("DEPRECATION")
      if (info.isInsideSecureHardware) "tee" else "software"
    }
    return mapOf("publicKey" to point(store.getCertificate(alias).publicKey as ECPublicKey), "backing" to backing, "chain" to chain.map { Base64.encodeToString(it.encoded, Base64.NO_WRAP) })
  }

  fun sign(alias: String, message: String): String {
    val key = store.getKey(alias, null) as? PrivateKey ?: throw IllegalStateException("This phone has no signing key for that account")
    val der = Signature.getInstance("SHA256withECDSA").run { initSign(key); update(message.toByteArray(Charsets.UTF_8)); sign() }
    return encode(rawSignature(der))
  }

  fun remove(alias: String) { if (store.containsAlias(alias)) store.deleteEntry(alias) }

  companion object {
    private const val PROVIDER = "AndroidKeyStore"
    private fun encode(b: ByteArray) = Base64.encodeToString(b, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

    /** Uncompressed point: 0x04, then x and y at 32 bytes each. */
    private fun point(k: ECPublicKey) = encode(byteArrayOf(4) + fixed(k.w.affineX) + fixed(k.w.affineY))
    private fun fixed(n: BigInteger): ByteArray = fixed(n.toByteArray())
    private fun fixed(raw: ByteArray): ByteArray { val b = raw.dropWhile { it == 0.toByte() }.toByteArray(); return ByteArray(32 - b.size) + b }

    /** Keystore returns ASN.1 DER. The rest of KiranaQ uses r and s side by side, as WebCrypto does. */
    internal fun rawSignature(der: ByteArray): ByteArray {
      var at = 2 // SEQUENCE tag and one length byte, which is all a P-256 signature needs
      fun integer(): ByteArray { check(der[at] == 2.toByte()) { "unexpected signature format" }; val n = der[at + 1].toInt(); val v = der.copyOfRange(at + 2, at + 2 + n); at += 2 + n; return fixed(v) }
      return integer() + integer()
    }
  }
}
