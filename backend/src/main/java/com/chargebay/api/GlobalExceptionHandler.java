package com.chargebay.api;

import com.chargebay.api.Contracts.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import org.springframework.http.*;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice
public class GlobalExceptionHandler {
    public static class Failure extends RuntimeException {
        public final ErrorCode code;
        public Failure(ErrorCode code) { this.code = code; }
    }

    public static ProblemDetail problem(ErrorCode code, String path) {
        int status = switch (code) {
            case INVALID_REQUEST -> 400;
            case UNAUTHENTICATED, INVALID_TICKET -> 401;
            case FORBIDDEN, CROSS_TENANT_FORBIDDEN -> 403;
            case NOT_FOUND -> 404;
            case METHOD_NOT_ALLOWED -> 405;
            case NOT_ACCEPTABLE -> 406;
            case CONNECTOR_BUSY, SESSION_CONFLICT -> 409;
            case UNSUPPORTED_MEDIA_TYPE -> 415;
            case COMMAND_REJECTED -> 422;
            case INTERNAL_ERROR -> 500;
            case COMMAND_FAILED -> 502;
            case CHARGER_OFFLINE -> 503;
            case COMMAND_TIMEOUT -> 504;
        };
        var body = ProblemDetail.forStatus(status);
        body.setInstance(URI.create(path));
        body.setTitle(HttpStatus.valueOf(status).getReasonPhrase());
        body.setDetail(code.name().toLowerCase(java.util.Locale.ROOT).replace('_', ' '));
        body.setProperty("errorCode", code.name());
        return body;
    }

    @ExceptionHandler(org.springframework.web.context.request.async.AsyncRequestNotUsableException.class)
    void disconnected() {
        // Streaming response has already closed.
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ProblemDetail> handle(Exception ex, HttpServletRequest request) {
        var code = switch (ex) {
            case Failure failure -> failure.code;
            case org.springframework.security.access.AccessDeniedException ignored -> ErrorCode.FORBIDDEN;
            case org.springframework.dao.OptimisticLockingFailureException ignored -> ErrorCode.CONNECTOR_BUSY;
            case org.springframework.http.converter.HttpMessageNotReadableException ignored -> ErrorCode.INVALID_REQUEST;
            case org.springframework.beans.TypeMismatchException ignored -> ErrorCode.INVALID_REQUEST;
            case ErrorResponse error -> switch (error.getStatusCode().value()) {
                case 400 -> ErrorCode.INVALID_REQUEST;
                case 404 -> ErrorCode.NOT_FOUND;
                case 405 -> ErrorCode.METHOD_NOT_ALLOWED;
                case 406 -> ErrorCode.NOT_ACCEPTABLE;
                case 415 -> ErrorCode.UNSUPPORTED_MEDIA_TYPE;
                default -> ErrorCode.INTERNAL_ERROR;
            };
            default -> ErrorCode.INTERNAL_ERROR;
        };
        if (code == ErrorCode.INTERNAL_ERROR)
            org.slf4j.LoggerFactory.getLogger(getClass()).error("Unexpected request failure", ex);
        var body = problem(code, request.getRequestURI());
        return ResponseEntity.status(body.getStatus()).contentType(MediaType.APPLICATION_PROBLEM_JSON).body(body);
    }
}
