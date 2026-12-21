module.exports=[
['Entrar con Google','Una sola entrada para crear la billetera o recuperar la existente. El selector de Google es externo.','login loading home'],
['Cobrar una venta','La confirmación llega cuando se verifica el pago. El código del prototipo es ilustrativo.','home charge qr received history receipt'],
['Enviar plata','La usuaria selecciona el contacto, escribe el valor y revisa el total antes de confirmar.','home recipient send check sent'],
['Apartar para materiales','Apartar cambia el disponible. Liberar devuelve la plata al saldo disponible.','home pots pocket potCheck reserved release home'],
['Ingresar efectivo','Rampa simulada. El proveedor se encarga de la identificación en la integración futura.','home ramp deposit quoteIn providerIn cashIn doneIn'],
['Retirar efectivo','Ejemplo de cotización y entrega. Los importes y la comisión son ficticios.','home ramp withdraw quoteOut providerOut cashOut doneOut'],
['Pedir ayuda por voz','La guía puede rellenar un borrador. La usuaria revisa y confirma de forma independiente.','home help voice transcript draft check sent'],
['Aprender a cobrar','La flor abre la guía. El cursor señala el control y espera a que la usuaria lo pulse.','home help point charge qr helpPay verify'],
['Consultar y salir','El historial queda bajo demanda. Cerrar sesión conserva la relación con la misma billetera.','home hidden home history paid home menu login'],
['Ayuda escrita y corrección','La pregunta escrita puede requerir aclarar el contacto. Los resúmenes nunca se confirman por voz.','recipient helpSend write ambiguous draft check underline'],
['Otros recorridos','Segundo contacto, creación de apartado, acceso guiado y preferencias. Estados independientes.','other otherCheck sentM newPot helpPot pointPot explain settings'],
['Ayuda contextual','Compartir, respuestas y alternativas. La guía local sigue disponible si falla la voz o la inferencia.','share qrInfo correct helpCash fee rate noMic noModel'],
['Interrupciones','Estados alternativos de acceso, cobro y envío. No repetir una operación con estado desconocido.','authCancel authError partial waiting offline pending insufficient failed'],
['Rampa no disponible','Cotización vencida y falta de cobertura. Ninguna de las dos permite continuar con una orden.','expired unavailable']
].map(([title,desc,ids],i)=>({title,desc,ids:ids.split(' '),alt:i>=10}))
