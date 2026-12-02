package com.bharatpath.modalnavigation

import android.graphics.Color
import android.os.Build
import android.view.View
import android.view.ViewTreeObserver
import android.view.Window
import androidx.core.view.WindowCompat
import com.facebook.react.uimanager.IllegalViewOperationException
import com.facebook.react.views.modal.ReactModalHostView
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ModalNavigationBarModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BharatPathModalNavigationBar")

    AsyncFunction("applyAsync") { viewTag: Int, lightBackground: Boolean ->
      val modal = try {
        appContext.findView<View>(viewTag) as? ReactModalHostView
      } catch (_: IllegalViewOperationException) {
        // The popup can close before the onShow call reaches the UI thread.
        return@AsyncFunction
      }
      val window = modal?.dialog?.window ?: return@AsyncFunction
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && window.decorView.isAttachedToWindow) {
        keepNavigationBarTransparent(window, lightBackground)
      }
    }.runOnQueue(Queues.MAIN)
  }

  @Suppress("DEPRECATION")
  private fun keepNavigationBarTransparent(window: Window, lightBackground: Boolean) {
    val decor = window.decorView
    val controller = WindowCompat.getInsetsController(window, decor)
    val observer = decor.viewTreeObserver
    val beforeDraw = ViewTreeObserver.OnPreDrawListener {
      // React Native reapplies the default contrast scrim when a dialog updates or resumes.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && window.isNavigationBarContrastEnforced) {
        window.isNavigationBarContrastEnforced = false
      }
      if (window.navigationBarColor != Color.TRANSPARENT) {
        window.navigationBarColor = Color.TRANSPARENT
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && window.navigationBarDividerColor != Color.TRANSPARENT) {
        window.navigationBarDividerColor = Color.TRANSPARENT
      }
      if (controller.isAppearanceLightNavigationBars != lightBackground) {
        controller.isAppearanceLightNavigationBars = lightBackground
      }
      true
    }

    beforeDraw.onPreDraw()
    observer.addOnPreDrawListener(beforeDraw)
    decor.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(view: View) = Unit

      override fun onViewDetachedFromWindow(view: View) {
        if (observer.isAlive) {
          observer.removeOnPreDrawListener(beforeDraw)
        }
        view.removeOnAttachStateChangeListener(this)
      }
    })
  }
}
