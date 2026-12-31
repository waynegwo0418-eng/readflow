# Keep Baybook ZONOS3-Mini JNI bindings and PcmSink callbacks intact under R8
-keep class app.baybook.data.speech.NativeTts { *; }
-keep interface app.baybook.data.speech.PcmSink { *; }
-keep class * implements app.baybook.data.speech.PcmSink { *; }
