//
//  Fixtures+Auth.swift
//  TimeHexTests
//

extension Fixtures {
    static let deviceTokenSuccess = """
    { "Success": true, "Message": "Device token created", "ResponseObject": { "Id": 4, "Key": "6f1c2e...-uuid" } }
    """

    static let deviceTokenBadCredentials = """
    { "Success": false, "Message": "Invalid credentials", "ResponseObject": null }
    """

    /// Throttling is a domain failure, not HTTP 429.
    static let deviceTokenRateLimited = """
    { "Success": false, "Message": "Rate limit exceeded (deviceTokenEmail)", "ResponseObject": null }
    """

    static let signupAvailabilityEnabled = """
    { "Enabled": true }
    """

    static let signupAvailabilityDisabled = """
    { "Enabled": false }
    """

    static let signupSuccess = """
    { "Success": true, "Message": "Signup successful", "ResponseObject": { "Id": 8, "Key": "signup-device-key" } }
    """

    static let signupDisabled = """
    { "Success": false, "Message": "Registration has been closed by the administrator.", "ResponseObject": null }
    """

    static let verificationSent = """
    { "Success": true, "Message": "Verification email sent", "ResponseObject": null }
    """

    static let verificationComplete = """
    { "Success": true, "Message": "Email verified", "ResponseObject": null }
    """
}
