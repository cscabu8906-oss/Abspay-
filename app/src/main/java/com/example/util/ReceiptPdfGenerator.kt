package com.example.util

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import androidx.core.content.FileProvider
import com.example.data.remote.ReceiptDataDto
import java.io.File
import java.io.FileOutputStream

object ReceiptPdfGenerator {

    fun shareDownloadedFile(context: Context, fileName: String, mimeType: String, bytes: ByteArray) {
        val safeName = fileName.replace(Regex("[^A-Za-z0-9._-]"), "_")
        val dir = File(context.cacheDir, "receipts").apply { mkdirs() }
        val file = File(dir, safeName)
        FileOutputStream(file).use { out -> out.write(bytes) }

        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = mimeType
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, safeName)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(shareIntent, "Save or Share $safeName"))
    }

    fun sharePdfReceipt(context: Context, receipt: ReceiptDataDto) {
        val dir = File(context.cacheDir, "receipts").apply { mkdirs() }
        val file = File(dir, "ABSPAY_Receipt_${receipt.referenceId}.pdf")

        val doc = PdfDocument()
        val pageInfo = PdfDocument.PageInfo.Builder(595, 842, 1).create()
        val page = doc.startPage(pageInfo)
        val canvas = page.canvas

        val headerPaint = Paint().apply {
            color = Color.parseColor("#0A2472")
            style = Paint.Style.FILL
        }
        canvas.drawRect(0f, 0f, 595f, 130f, headerPaint)

        val titlePaint = Paint().apply {
            color = Color.WHITE
            textSize = 28f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        canvas.drawText("ABSPAY", 40f, 60f, titlePaint)

        val subPaint = Paint().apply {
            color = Color.parseColor("#BAE6FD")
            textSize = 13f
        }
        canvas.drawText("Smart Recharge. Secure Payments. Powerful APIs.", 40f, 88f, subPaint)
        canvas.drawText("OFFICIAL TRANSACTION RECEIPT", 40f, 112f, subPaint)

        val labelPaint = Paint().apply {
            color = Color.parseColor("#475569")
            textSize = 13f
        }
        val valuePaint = Paint().apply {
            color = Color.parseColor("#0F172A")
            textSize = 14f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        val linePaint = Paint().apply {
            color = Color.parseColor("#CBD9F6")
            strokeWidth = 1f
        }

        val rows = listOf(
            "Reference ID" to receipt.referenceId,
            "Status" to receipt.status.uppercase(),
            "Service Type" to receipt.txnType.replace('_', ' ').uppercase(),
            "Amount" to "INR ${receipt.amountRupees}",
            "Fee" to "INR ${receipt.feeRupees}",
            "Subscriber / Consumer" to receipt.subscriberNumber.ifBlank { "-" },
            "Operator / Biller" to receipt.operatorOrBiller,
            "Operator Ref" to (receipt.operatorRef ?: "-"),
            "Provider Txn ID" to (receipt.providerTxnId ?: "-"),
            "Customer" to "${receipt.customerName} (${receipt.customerMobile})",
            "Timestamp" to receipt.createdAt
        )

        var y = 180f
        rows.forEach { (label, value) ->
            canvas.drawText(label, 40f, y, labelPaint)
            canvas.drawText(value, 240f, y, valuePaint)
            canvas.drawLine(40f, y + 14f, 555f, y + 14f, linePaint)
            y += 42f
        }

        canvas.drawText(
            "Verified by ABSPAY Centralized Hostinger VPS Ledger",
            40f,
            780f,
            labelPaint
        )

        doc.finishPage(page)
        FileOutputStream(file).use { out -> doc.writeTo(out) }
        doc.close()

        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "application/pdf"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, "ABSPAY Receipt ${receipt.referenceId}")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(shareIntent, "Save or Share Receipt PDF"))
    }
}
