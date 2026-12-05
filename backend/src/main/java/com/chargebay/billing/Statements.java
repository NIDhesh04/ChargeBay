package com.chargebay.billing;

import com.chargebay.api.GlobalExceptionHandler.Failure;
import jakarta.servlet.http.HttpServletResponse;
import java.io.*;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.util.*;
import java.util.stream.Collectors;
import org.openpdf.text.Document;
import org.openpdf.text.Font;
import org.openpdf.text.Paragraph;
import org.openpdf.text.pdf.PdfWriter;
import org.springframework.jdbc.core.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import static com.chargebay.api.Contracts.decimal;
import static com.chargebay.api.Contracts.ErrorCode.*;

@Service
public class Statements {
    private final JdbcTemplate db;
    public Statements(JdbcTemplate db) { this.db=db; }

    private static final String HEADER = "invoiceId,sessionId,registration,issuedAt,energyKwh,energyInr,idleInr,cgstInr,sgstInr,totalInr";
    private static final String ROWS = """
            select i.*,coalesce(s.vehicle_registration,v.registration) as registration from invoices i
            join charging_sessions s on s.id=i.session_id and s.fleet_id=i.fleet_id
            join vehicles v on v.id=s.vehicle_id and v.fleet_id=i.fleet_id
            where i.fleet_id=? and i.cycle=? order by i.issued_at,i.id
            """;

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public void export(UUID fleet,String cycle,boolean pdf,HttpServletResponse response) throws IOException {
        if (!cycle.matches("[0-9]{4}-(0[1-9]|1[0-2])")) throw new Failure(INVALID_REQUEST);
        if (!db.queryForObject("select exists(select 1 from invoices where fleet_id=? and cycle=?)",
                Boolean.class,fleet,cycle)) throw new Failure(NOT_FOUND);
        response.setContentType(pdf?"application/pdf":"text/csv;charset=UTF-8");
        response.setHeader("Content-Disposition","attachment; filename=\"chargebay-"+cycle+(pdf?".pdf":".csv")+"\"");
        var out = response.getOutputStream();
        if (pdf) pdf(out,fleet,cycle);
        else {
            var writer = new BufferedWriter(new OutputStreamWriter(out,StandardCharsets.UTF_8));
            writer.write(HEADER+"\r\n");
            rows(fleet,cycle,rs -> {
                try {
                    writer.write(fields(rs).stream().map(Statements::quote).collect(Collectors.joining(",")));
                    writer.write("\r\n");
                } catch (IOException failed) { throw new UncheckedIOException(failed); }
            });
            writer.flush();
        }
    }

    private void rows(UUID fleet,String cycle,RowCallbackHandler handler) {
        // A positive fetch size inside the read transaction enables PostgreSQL cursor streaming.
        db.query(ROWS,ps -> {
            ps.setObject(1,fleet);
            ps.setString(2,cycle);
            ps.setFetchSize(128);
        },handler);
    }

    private static String quote(String s) {
        if (!s.contains(",") && !s.contains("\"") && !s.contains("\n") && !s.contains("\r")) return s;
        return "\""+s.replace("\"","\"\"")+"\"";
    }

    private static List<String> fields(ResultSet rs) throws SQLException {
        return List.of(rs.getString("id"),rs.getString("session_id"),rs.getString("registration"),
                rs.getTimestamp("issued_at").toInstant().toString(),decimal(rs.getBigDecimal("energy_kwh"),3),
                decimal(rs.getBigDecimal("energy_inr"),2),decimal(rs.getBigDecimal("idle_inr"),2),
                decimal(rs.getBigDecimal("cgst_inr"),2),decimal(rs.getBigDecimal("sgst_inr"),2),
                decimal(rs.getBigDecimal("total_inr"),2));
    }

    private void pdf(OutputStream out,UUID fleet,String cycle) {
        var doc = new Document();
        PdfWriter.getInstance(doc,out).setCloseStream(false);
        doc.open();
        try {
            var title = new Font(Font.HELVETICA,18,Font.BOLD);
            var body = new Font(Font.HELVETICA,10);
            doc.add(new Paragraph("ChargeBay   /   Fleet statement   /   "+cycle,title));
            doc.add(new Paragraph("Fleet "+fleet+"    |    Amounts in INR",body));
            BigDecimal[] totals = new BigDecimal[6];
            Arrays.fill(totals,BigDecimal.ZERO);
            rows(fleet,cycle,rs -> {
                var f = fields(rs);
                for (int i=0;i<6;i++) totals[i]=totals[i].add(new BigDecimal(f.get(i+4)));
                var p = new Paragraph(f.get(2)+"    |    "+f.get(3)+"    |    Total INR "+f.get(9)+"\n"+
                        "Invoice "+f.get(0)+"\nSession "+f.get(1)+"\n",body);
                db.query("""
                        select * from invoice_lines where invoice_id=?
                        order by case slab when 'OFF_PEAK' then 1 when 'STANDARD' then 2 else 3 end
                        """,(RowCallbackHandler) line -> {
                    p.add(line.getString("slab")+"    "+decimal(line.getBigDecimal("energy_kwh"),3)+" kWh x "+
                            decimal(line.getBigDecimal("rate_inr"),2)+" = "+decimal(line.getBigDecimal("amount_inr"),2)+"\n");
                },rs.getObject("id"));
                p.add(f.get(4)+" kWh    Energy "+f.get(5)+"    Idle ("+rs.getInt("idle_minutes")+" min) "+f.get(6)+
                        "    CGST "+f.get(7)+"    SGST "+f.get(8));
                p.setSpacingBefore(14);
                p.setKeepTogether(true);
                doc.add(p);
            });
            var total = new Paragraph("Cycle total    INR "+totals[5]+"    |    "+totals[0]+" kWh\n"+
                    "Energy "+totals[1]+"    Idle "+totals[2]+"    CGST "+totals[3]+"    SGST "+totals[4],body);
            total.setSpacingBefore(20);
            total.setKeepTogether(true);
            doc.add(total);
        } finally { doc.close(); }
    }
}
