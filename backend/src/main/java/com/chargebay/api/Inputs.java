package com.chargebay.api;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.*;
import static com.chargebay.api.Contracts.ErrorCode.INVALID_REQUEST;
import com.chargebay.api.GlobalExceptionHandler.Failure;

public record Inputs(Map<String,String[]> params) {
    public static Inputs read(HttpServletRequest request,String... allowed) throws IOException {
        var params=request.getParameterMap();
        if (!Set.of(allowed).containsAll(params.keySet()) || request.getInputStream().read()!=-1)
            throw new Failure(INVALID_REQUEST);
        for (var values : params.values())
            if (values.length!=1 || values[0].isBlank()) throw new Failure(INVALID_REQUEST);
        return new Inputs(params);
    }

    public String get(String key) { return params.containsKey(key)?params.get(key)[0]:null; }
    public UUID id(String key) { return get(key)==null?null:uuid(get(key)); }
    public static UUID uuid(String value) {
        if (!value.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")) throw new Failure(INVALID_REQUEST);
        return UUID.fromString(value);
    }
    public <E extends Enum<E>> E value(String key,Class<E> type) {
        if (get(key)==null) return null;
        try { return Enum.valueOf(type,get(key)); }
        catch (IllegalArgumentException ex) { throw new Failure(INVALID_REQUEST); }
    }
    private int number(String key,int fallback) {
        var value=get(key);
        if (value==null) return fallback;
        if (!value.matches("[0-9]+")) throw new Failure(INVALID_REQUEST);
        try { return Integer.parseInt(value); }
        catch (NumberFormatException ex) { throw new Failure(INVALID_REQUEST); }
    }
    public int page() { return number("page",0); }
    public int size() {
        int size=number("size",20);
        if (size<1 || size>100) throw new Failure(INVALID_REQUEST);
        return size;
    }
}
